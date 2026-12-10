import { execFile } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isAbsolute, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createCommercialVideoPolicy } from '../../server/commercial-video.mjs';
import { openDatabase, transaction } from '../../server/database.mjs';
import { problem } from '../../server/errors.mjs';
import { json, jsonBody } from '../../server/http.mjs';
import { createComfyUiClient } from '../../server/providers/comfyui.mjs';
import { ProviderError } from '../../server/providers/http.mjs';
import { RUNPOD_VIDEO_MAX_BYTES, runpodJobId, sha256Digest } from '../../server/providers/runpod-gpu.mjs';
import { isWorkflowDuration } from '../../server/providers/workflow.mjs';

const execute = promisify(execFile);
const digest = value => createHash('sha256').update(value).digest('hex');
const videoSizes = new Set(Object.values(createCommercialVideoPolicy().config().dimensions).map(size => size.join('x')));
const jobRoute = /^\/v1\/jobs\/([0-9a-f-]{36})(?:\/(result|delivered))?$/;
const MAX_WORKFLOW_BYTES = 1024 * 1024;

export async function readPodWorkflow(path, expectedDigest) {
  if (!sha256Digest.test(expectedDigest) || !isAbsolute(path)) {
    throw new TypeError('Configura una ruta absoluta y la huella del workflow aprobado.');
  }
  const info = await lstat(path);
  if (!info.isFile() || info.size > MAX_WORKFLOW_BYTES) throw new TypeError('El descriptor del workflow no es válido.');
  const bytes = await readFile(path);
  if (digest(bytes) !== expectedDigest) throw new TypeError('El descriptor del workflow cambió.');
  return JSON.parse(bytes.toString('utf8'));
}

export async function createPodGateway({
  root, token, workflow, comfyUrl = 'http://127.0.0.1:8188', fetchImpl, ffprobe = 'ffprobe',
  autoStart = true, now = Date.now, leaseMs = 30 * 60_000, dispatchGraceMs = 30_000, logger = console,
} = {}) {
  if (!isAbsolute(root) || typeof token !== 'string' || token.length < 32 || !/^[A-Za-z0-9_.~-]+$/.test(token)) {
    throw new TypeError('El gateway requiere un directorio absoluto y un token privado.');
  }
  const base = new URL(comfyUrl);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.pathname !== '/') {
    throw new TypeError('ComfyUI debe estar en HTTP de loopback en el Pod.');
  }
  const profiles = approvedProfiles(workflow);
  const comfy = createComfyUiClient({ url: comfyUrl, workflow, allowSubmission: true, fetchImpl });
  const secret = Buffer.from(digest(token), 'hex');
  const stateDir = join(root, 'state');
  const rawDir = join(root, 'comfy-output');
  await mkdir(rawDir, { recursive: true, mode: 0o700 });
  const db = openDatabase(stateDir);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pod_jobs (
      id TEXT PRIMARY KEY,
      request_hash TEXT NOT NULL,
      request_json TEXT,
      status TEXT NOT NULL CHECK (status IN ('queued','processing','completed','failed','delivered')),
      created_at INTEGER NOT NULL,
      dispatched_at INTEGER,
      dispatches INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT,
      bytes INTEGER
    );
  `);
  const find = db.prepare('SELECT * FROM pod_jobs WHERE id = ?');
  const queued = db.prepare("SELECT * FROM pod_jobs WHERE status IN ('queued','processing') ORDER BY created_at, id LIMIT 1");
  const openCount = db.prepare("SELECT count(*) AS total FROM pod_jobs WHERE status IN ('queued','processing','completed')");
  const insert = db.prepare("INSERT INTO pod_jobs(id, request_hash, request_json, status, created_at) VALUES (?, ?, ?, 'queued', ?) RETURNING *");
  const dispatched = db.prepare("UPDATE pod_jobs SET status = 'processing', dispatched_at = ?, dispatches = dispatches + 1 WHERE id = ?");
  const finish = db.prepare("UPDATE pod_jobs SET status = 'completed', request_json = NULL, sha256 = ?, bytes = ? WHERE id = ?");
  const fail = db.prepare("UPDATE pod_jobs SET status = 'failed', request_json = NULL WHERE id = ?");
  const acknowledge = db.prepare("UPDATE pod_jobs SET status = 'delivered' WHERE id = ?");
  const controller = new AbortController();
  const { signal } = controller;
  let active;
  let stopping = false;
  let shutdown;

  const rawJobDir = id => join(rawDir, `job-${id}`);
  const resultPath = id => join(stateDir, id, 'video.mp4');

  function enqueue(id, input) {
    const request = JSON.stringify(videoRequest(input, profiles));
    const hash = digest(request);
    return transaction(db, () => {
      const old = find.get(id);
      if (old) {
        if (old.request_hash !== hash) throw problem(409, 'job_conflict', 'El identificador corresponde a otro trabajo.');
        return old;
      }
      if (openCount.get().total >= 20) throw problem(429, 'pod_queue_full', 'El Pod está ocupado.');
      return insert.get(id, hash, request, now());
    });
  }

  async function step() {
    const row = queued.get();
    if (!row) return;
    const { id } = row;
    if (now() - row.created_at > leaseMs) {
      if (row.dispatched_at !== null) {
        await comfy.cancelPending(id, { signal }).catch(() => {});
        await comfy.interrupt(id, { signal }).catch(() => {});
      }
      fail.run(id);
      return;
    }
    const input = JSON.parse(row.request_json);
    try {
      if (await exists(resultPath(id))) {
        const result = await inspectVideo(resultPath(id), input, ffprobe, signal);
        finish.run(result.sha256, result.bytes, id);
        return;
      }
      if (row.dispatched_at !== null) {
        const history = (await comfy.getHistory(id, { signal }))?.[id];
        if (history?.status?.status_str === 'error') {
          fail.run(id);
          return;
        }
        if (history?.status?.completed === true) {
          const item = history.outputs?.[workflow.output.node]?.[workflow.output.field];
          const [video] = Array.isArray(item) ? item : [];
          if (item?.length !== 1 || video?.type !== 'output' || video.subfolder !== `job-${id}`
              || !safeVideoFilename(video.filename)) {
            fail.run(id);
            return;
          }
          await saveResult(join(rawJobDir(id), video.filename), id, input);
          return;
        }
        const queue = await comfy.getQueue({ signal });
        if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) return;
        if ([...queue.queue_running, ...queue.queue_pending].some(item => item?.[1] === id)) return;
        if (now() - row.dispatched_at < dispatchGraceMs) return;
        const recovered = await recoverVideo(rawJobDir(id));
        if (recovered) {
          await saveResult(recovered, id, input);
          return;
        }
        if (row.dispatches >= 2) {
          fail.run(id);
          return;
        }
      } else {
        const queue = await comfy.getQueue({ signal });
        if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) return;
      }
      const timestamp = now();
      dispatched.run(timestamp, id);
      const response = await comfy.submit({ ...input, outputPrefix: `job-${id}/video` }, { signal, promptId: id });
      if (response.id !== id) fail.run(id);
    } catch (error) {
      if (signal.aborted) return;
      const retryable = error instanceof ProviderError && error.retryable;
      if (!retryable) fail.run(id);
      logger.error('Error de procesamiento del Pod:', retryable ? 'temporal' : 'terminal');
    }
  }

  async function saveResult(source, id, input) {
    const raw = await lstat(source);
    if (!(await lstat(rawJobDir(id))).isDirectory() || !raw.isFile() || raw.size < 12 || raw.size > RUNPOD_VIDEO_MAX_BYTES) {
      throw new TypeError('ComfyUI no dejó un archivo regular en la carpeta del trabajo.');
    }
    const temporary = await mkdtemp(join(stateDir, '.result-'));
    const output = join(temporary, 'video.mp4');
    try {
      await copyFile(source, output, constants.COPYFILE_EXCL);
      await chmod(output, 0o600);
      const result = await inspectVideo(output, input, ffprobe, signal);
      await mkdir(join(stateDir, id), { recursive: true, mode: 0o700 });
      await link(output, resultPath(id));
      finish.run(result.sha256, result.bytes, id);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  async function dispatch(req, res) {
    const authorization = req.headers.authorization ?? '';
    const candidate = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!timingSafeEqual(secret, Buffer.from(digest(candidate), 'hex'))) {
      throw problem(401, 'pod_unauthorized', 'Autenticación del Pod requerida.');
    }
    const url = new URL(req.url, 'http://gateway.invalid');
    if (url.search || url.hash) throw problem(404, 'pod_not_found', 'Ruta del Pod no disponible.');
    if (url.pathname === '/v1/health' && req.method === 'GET') {
      let ready = false;
      try {
        const stats = await comfy.getSystemStats({ signal });
        ready = stats?.devices?.some?.(device => device?.type === 'cuda') === true;
      } catch { /* ComfyUI may still be initializing. */ }
      return json(res, 200, { ready, workflow: { id: workflow.id, version: workflow.version }, profiles: [...profiles] });
    }
    const [, id, action] = jobRoute.exec(url.pathname) ?? [];
    if (!id || !runpodJobId.test(id)) throw problem(404, 'pod_not_found', 'Ruta del Pod no disponible.');
    if (!action && req.method === 'PUT') {
      return json(res, 200, publicStatus(enqueue(id, await jsonBody(req))));
    }
    const row = find.get(id);
    if (!row) throw problem(404, 'pod_not_found', 'Trabajo del Pod no encontrado.');
    if (!action && req.method === 'GET') return json(res, 200, publicStatus(row));
    if (action === 'result' && req.method === 'GET' && row.status === 'completed') {
      res.writeHead(200, {
        'Content-Type': 'video/mp4', 'Content-Length': row.bytes,
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      });
      return pipeline(createReadStream(resultPath(id), { flags: constants.O_RDONLY | constants.O_NOFOLLOW }), res);
    }
    if (action === 'delivered' && req.method === 'POST') {
      const body = await jsonBody(req);
      if (!['completed', 'delivered'].includes(row.status) || body?.sha256 !== row.sha256) {
        throw problem(409, 'delivery_not_verified', 'La huella durable no coincide con el archivo del Pod.');
      }
      acknowledge.run(id);
      await rm(join(stateDir, id), { recursive: true, force: true });
      await rm(rawJobDir(id), { recursive: true, force: true });
      return json(res, 200, { delivered: true });
    }
    throw problem(404, 'pod_not_found', 'Ruta del Pod no disponible.');
  }

  const server = createServer({ requestTimeout: 10_000, headersTimeout: 8000, maxHeaderSize: 8192 }, async (req, res) => {
    try {
      await dispatch(req, res);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      const status = error.status >= 400 && error.status < 500 ? error.status : 500;
      req.resume();
      return json(res, status, { error: { code: status === 500 ? 'pod_internal' : error.code } });
    }
  });

  function tick() {
    if (!stopping && !active) active = step().finally(() => { active = undefined; });
    return active;
  }
  const timer = autoStart ? setInterval(() => tick()?.catch(() => logger.error('Error interno en la cola del Pod.')), 2000) : undefined;

  function close() {
    if (shutdown) return shutdown;
    stopping = true;
    clearInterval(timer);
    controller.abort();
    shutdown = (async () => {
      try {
        if (server.listening) await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
        await active;
      } finally {
        db.close();
      }
    })();
    return shutdown;
  }

  return { server, tick, close };
}

function approvedProfiles(workflow) {
  const { bindings, output, profiles } = workflow ?? {};
  if (!output || typeof output.node !== 'string' || !Object.hasOwn(workflow.graph ?? {}, output.node)
      || !['videos', 'gifs'].includes(output.field) || !Array.isArray(profiles) || profiles.length === 0
      || !Object.hasOwn(bindings ?? {}, 'outputPrefix')) {
    throw new TypeError('El workflow requiere perfiles explícitos, un nodo de resultado MP4 y su prefijo de salida.');
  }
  const approved = new Set();
  const durations = new Set();
  for (const profile of profiles) {
    const { width, height, fps, seconds } = profile ?? {};
    if (!Number.isInteger(width) || !Number.isInteger(height) || !videoSizes.has(`${width}x${height}`)
        || fps !== 24 || !isWorkflowDuration(seconds)) {
      throw new TypeError('El descriptor contiene un perfil de video inválido.');
    }
    const key = profileKey(width, height, seconds);
    if (approved.has(key)) throw new TypeError('El descriptor contiene un perfil de video duplicado.');
    approved.add(key);
    durations.add(seconds);
  }
  if (durations.size > 1 && !Object.hasOwn(bindings, 'frames')) {
    throw new TypeError('El workflow requiere una entrada de fotogramas para declarar varias duraciones.');
  }
  return approved;
}

function videoRequest(input, profiles) {
  const { prompt, width, height, fps, seconds, seed } = input ?? {};
  if (typeof prompt !== 'string' || prompt.length < 1 || prompt.length > 2000
      || !Number.isInteger(width) || !Number.isInteger(height) || !isWorkflowDuration(seconds)
      || !profiles.has(profileKey(width, height, seconds))
      || fps !== 24 || !Number.isSafeInteger(seed) || seed < 0) {
    throw problem(422, 'unsupported_profile', 'El trabajo no pertenece a los perfiles aprobados del Pod.');
  }
  return { prompt, width, height, fps, seconds, seed };
}

function profileKey(width, height, seconds) {
  return `${width}x${height}@${seconds}s`;
}

function publicStatus(row) {
  return { status: row.status, ...(row.status === 'completed' ? { sha256: row.sha256, bytes: row.bytes } : {}) };
}

function safeVideoFilename(name) {
  return typeof name === 'string' && /^video[A-Za-z0-9_-]{0,140}\.mp4$/.test(name);
}

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function recoverVideo(directory) {
  if (!await exists(directory) || !(await lstat(directory)).isDirectory()) return null;
  const files = (await readdir(directory, { withFileTypes: true })).filter(file => file.isFile() && safeVideoFilename(file.name));
  return files.length === 1 ? join(directory, files[0].name) : null;
}

async function inspectVideo(path, input, ffprobe, signal) {
  const file = await lstat(path);
  if (!file.isFile() || file.size < 12 || file.size > RUNPOD_VIDEO_MAX_BYTES) {
    throw new Error('El archivo supera el perfil admitido.');
  }
  const { stdout } = await execute(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
    signal, killSignal: 'SIGKILL', timeout: 8000, maxBuffer: 128 * 1024,
  });
  const { streams, format } = JSON.parse(stdout);
  const [video, audio] = streams ?? [];
  if (!video || video.codec_type !== 'video' || video.codec_name !== 'h264' || video.pix_fmt !== 'yuv420p'
      || streams.length > 2 || (audio && (audio.codec_type !== 'audio' || audio.codec_name !== 'aac'))
      || video.width !== input.width || video.height !== input.height
      || video.avg_frame_rate !== `${input.fps}/1` || Number(video.nb_frames) !== input.fps * input.seconds
      || !format?.format_name?.split(',').includes('mp4')
      || !Number.isFinite(Number(format.duration)) || Math.abs(Number(format.duration) - input.seconds) > 0.05) {
    throw new Error('El video no coincide con el perfil aprobado.');
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { flags: constants.O_RDONLY | constants.O_NOFOLLOW, signal })) {
    hash.update(chunk);
  }
  return { bytes: file.size, sha256: hash.digest('hex') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const root = resolve(process.env.GISRCORP_POD_ROOT || '/workspace/gisrcorp');
    if (!root.startsWith('/workspace/')) throw new Error('Ruta del volumen no válida.');
    const port = Number(process.env.GISRCORP_POD_PORT || 3100);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Puerto no válido.');
    const workflow = await readPodWorkflow(join(root, 'workflow.json'), process.env.GISRCORP_POD_WORKFLOW_SHA256);
    const gateway = await createPodGateway({ root, token: process.env.RUNPOD_GATEWAY_TOKEN, workflow });
    gateway.server.on('error', () => { console.error('No se pudo abrir el puerto del gateway.'); void gateway.close(); process.exitCode = 1; });
    gateway.server.listen(port, '0.0.0.0', () => console.log(`Gateway GISRCORP en puerto ${port}.`));
    for (const action of ['SIGINT', 'SIGTERM']) process.once(action, () => void gateway.close());
  } catch {
    console.error('El gateway no pudo iniciarse. Comprueba el volumen, workflow, puerto y token.');
    process.exitCode = 1;
  }
}
