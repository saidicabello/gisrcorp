import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createProviderHttp, ProviderError } from './http.mjs';

export const RUNPOD_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const runpodJobId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const sha256Digest = /^[0-9a-f]{64}$/;
const name = 'runpod-pod';

export function createRunPodGpuProvider({
  url, token, fetchImpl, pollMs = 2000, timeoutMs = 30 * 60_000,
} = {}) {
  const base = gatewayUrl(url);
  if (typeof token !== 'string' || Buffer.byteLength(token) < 32 || !/^[A-Za-z0-9_.~-]+$/.test(token)) {
    throw new TypeError('El gateway requiere un token de al menos 32 caracteres de URL segura.');
  }
  const http = createProviderHttp(name, { token, fetchImpl });
  const media = createProviderHttp(name, { token, fetchImpl, timeoutMs: 120_000 });
  const endpoint = path => new URL(`v1/${path}`, base);
  const json = async (path, options) => (await http.json(endpoint(path), options)).data;

  return {
    name,
    health: ({ signal } = {}) => json('health', { signal }),

    async render(job, targetPath, { signal } = {}) {
      if (!isAbsolute(targetPath)) throw new TypeError('El archivo de destino requiere una ruta absoluta.');
      const path = jobPath(job.id);
      const deadline = AbortSignal.timeout(timeoutMs);
      signal = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const { prompt, width, height, fps, seconds, seed } = job;
      let state = await json(path, {
        method: 'PUT', body: { prompt, width, height, fps, seconds, seed }, signal,
      });
      for (;;) {
        if (state?.status === 'completed') break;
        if (['failed', 'delivered'].includes(state?.status)) {
          throw new ProviderError(name, 'El gateway no dispone de un resultado recuperable.');
        }
        if (!['queued', 'processing'].includes(state?.status)) {
          throw new ProviderError(name, 'El gateway devolvió un estado inesperado.');
        }
        await delay(pollMs, undefined, { signal });
        try {
          state = await json(path, { signal });
        } catch (error) {
          if (!(error instanceof ProviderError) || !error.retryable) throw error;
        }
      }
      if (!Number.isSafeInteger(state.bytes) || state.bytes < 12 || state.bytes > RUNPOD_VIDEO_MAX_BYTES
          || typeof state.sha256 !== 'string' || !sha256Digest.test(state.sha256)) {
        throw new ProviderError(name, 'El gateway devolvió un identificador de resultado inválido.');
      }
      await retrieveMedia(media, endpoint(`${path}/result`), state, targetPath, signal);
      return { bytes: state.bytes, sha256: state.sha256 };
    },

    async confirmDelivery(job, { sha256 }, { signal } = {}) {
      if (typeof sha256 !== 'string' || !sha256Digest.test(sha256)) {
        throw new TypeError('La entrega durable requiere una huella SHA-256 verificada.');
      }
      await json(`${jobPath(job.id)}/delivered`, { method: 'POST', body: { sha256 }, signal });
    },
  };
}

function jobPath(id) {
  if (typeof id !== 'string' || !runpodJobId.test(id)) {
    throw new TypeError('El gateway requiere un identificador canónico del trabajo.');
  }
  return `jobs/${id}`;
}

function gatewayUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('El origen HTTPS del gateway no es válido.');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new TypeError('El gateway requiere un origen HTTPS sin credenciales, ruta ni parámetros.');
  }
  return url;
}

async function retrieveMedia(http, url, { bytes, sha256 }, targetPath, signal) {
  const response = await http.request(url, { signal, accept: 'video/mp4' });
  const contentLength = response.headers.get('Content-Length');
  if (!response.body || response.headers.get('Content-Type')?.split(';')[0] !== 'video/mp4'
      || (contentLength !== null && Number(contentLength) !== bytes)) {
    await response.body?.cancel().catch(() => {});
    throw new ProviderError(name, 'El gateway devolvió una respuesta de video inválida.');
  }
  const workspace = await mkdtemp(join(dirname(targetPath), '.download-'));
  const output = join(workspace, 'video.mp4');
  const hash = createHash('sha256');
  let size = 0;
  try {
    const verify = new Transform({
      transform(chunk, encoding, done) {
        size += chunk.length;
        if (size > bytes) return done(new ProviderError(name, 'El video excede el tamaño anunciado.'));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(output, { flags: 'wx', mode: 0o600 }), { signal });
    if (size !== bytes || hash.digest('hex') !== sha256) {
      throw new ProviderError(name, 'El contenido descargado no coincide con su huella del gateway.');
    }
    signal.throwIfAborted();
    await link(output, targetPath);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
