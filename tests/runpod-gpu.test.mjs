import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createRunPodGpuProvider } from '../server/providers/runpod-gpu.mjs';
import { createPodGateway, readPodWorkflow } from '../workers/runpod/gateway.mjs';

const execute = promisify(execFile);
const token = 'gpu-gateway-fixture-token-not-used-outside-tests';
const fixed = { prompt: 'Figuras geométricas de papel', width: 1280, height: 720, fps: 24, seconds: 5, seed: 813 };
const workflow = {
  id: 'contract-test', version: '1', profiles: [{ width: 1280, height: 720, fps: 24, seconds: 5 }],
  graph: {
    1: { class_type: 'SyntheticFixture', inputs: { text: '', filename_prefix: '' } },
  },
  bindings: { prompt: ['1', 'text'], outputPrefix: ['1', 'filename_prefix'] },
  output: { node: '1', field: 'videos' },
};

test('RunPod gateway reconciles a lost upstream submission across restart and retains media until durable ACK', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-runpod-gateway-'));
  const job = { id: randomUUID(), ...fixed };
  const path = `v1/jobs/${job.id}`;
  const authorization = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let gateway;
  let address;
  let upstream = 'missing';
  let submits = 0;
  const fetchImpl = async (url, request) => {
    if (url.pathname === '/system_stats') return Response.json({ devices: [{ type: 'cuda', name: 'A40' }] });
    if (url.pathname === '/queue') {
      return Response.json({ queue_running: upstream === 'running' ? [[0, job.id]] : [], queue_pending: [] });
    }
    if (url.pathname === `/history/${job.id}`) {
      return Response.json(upstream === 'completed' ? {
        [job.id]: {
          status: { completed: true, status_str: 'success' },
          outputs: { 1: { videos: [{ filename: 'video_00001.mp4', subfolder: `job-${job.id}`, type: 'output' }] } },
        },
      } : {});
    }
    if (url.pathname === '/prompt') {
      const submitted = JSON.parse(request.body);
      assert.equal(submitted.prompt_id, job.id);
      assert.equal(submitted.prompt['1'].inputs.filename_prefix, `job-${job.id}/video`);
      assert.equal(submitted.prompt['1'].inputs.text, job.prompt);
      submits++;
      upstream = 'running';
      throw new TypeError('Simulated connection loss after upstream admission');
    }
    assert.fail(`Unexpected ComfyUI request ${url.pathname}`);
  };

  async function launch() {
    gateway = await createPodGateway({ root, token, workflow, fetchImpl, autoStart: false, logger: { error() {} } });
    gateway.server.listen(0, '127.0.0.1');
    await once(gateway.server, 'listening');
    address = `http://127.0.0.1:${gateway.server.address().port}/`;
  }
  const request = (route, options) => fetch(new URL(route, address), options);
  const put = input => request(path, { method: 'PUT', headers: authorization, body: JSON.stringify(input) });

  t.after(async () => { await gateway?.close(); await rm(root, { recursive: true, force: true }); });
  await launch();
  assert.equal((await request('v1/health')).status, 401);
  assert.equal((await request('v1/health', { headers: authorization }).then(response => response.json())).ready, true);
  assert.equal((await put({ ...job, width: 720, height: 1280 })).status, 422);
  assert.equal((await put(job).then(response => response.json())).status, 'queued');
  assert.equal((await put(job).then(response => response.json())).status, 'queued');
  assert.equal((await put({ ...job, prompt: 'Otra solicitud legítima' })).status, 409);
  await gateway.tick();
  assert.equal(submits, 1);

  await gateway.close();
  gateway = undefined;
  await launch();
  assert.equal((await put(job).then(response => response.json())).status, 'processing');
  await gateway.tick();
  assert.equal(submits, 1);

  const directory = join(root, 'comfy-output', `job-${job.id}`);
  const rawPath = join(directory, 'video_00001.mp4');
  await mkdir(directory);
  await execute('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:size=1280x720:rate=24',
    '-t', '5', '-an', '-codec:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', rawPath,
  ]);
  upstream = 'completed';
  await gateway.tick();
  const provider = createRunPodGpuProvider({ url: address, token, pollMs: 10 });
  const privatePath = join(root, 'railway-copy.mp4');
  const result = await provider.render(job, privatePath);
  assert.equal(result.sha256, createHash('sha256').update(await readFile(rawPath)).digest('hex'));
  assert.deepEqual(await readFile(privatePath), await readFile(rawPath));

  const wrong = await request(`${path}/delivered`, {
    method: 'POST', headers: authorization, body: JSON.stringify({ sha256: 'f'.repeat(64) }),
  });
  assert.equal(wrong.status, 409);
  assert.ok((await stat(rawPath)).size > 12);
  await provider.confirmDelivery(job, result);
  await provider.confirmDelivery(job, result);
  assert.equal((await request(`${path}/result`, { headers: authorization })).status, 404);
  await assert.rejects(stat(rawPath), { code: 'ENOENT' });
  await assert.rejects(stat(join(root, 'state', job.id, 'video.mp4')), { code: 'ENOENT' });
  assert.ok((await stat(privatePath)).size > 12);
});

test('Railway rejects a truncated or substituted Pod result and keeps its destination private', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-runpod-provider-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'video.mp4');
  const bytes = Buffer.from('synthetic-provider-fixture');
  const provider = createRunPodGpuProvider({
    url: 'https://pod.example', token,
    fetchImpl: async (url, request) => {
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.Authorization, `Bearer ${token}`);
      if (url.pathname.endsWith('/result')) {
        return new Response(bytes, { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length) } });
      }
      return Response.json({ status: 'completed', bytes: bytes.length, sha256: 'a'.repeat(64) });
    },
  });

  await assert.rejects(provider.render({ id: randomUUID(), ...fixed }, path), /huella/);
  await assert.rejects(stat(path), { code: 'ENOENT' });
  assert.throws(() => createRunPodGpuProvider({ url: 'http://outside.example', token }), /HTTPS/);
});

test('Pod pins its local workflow descriptor to the operator-supplied digest', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-runpod-workflow-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'workflow.json');
  const bytes = JSON.stringify(workflow);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await writeFile(path, bytes);
  assert.deepEqual(await readPodWorkflow(path, sha256), workflow);
  await writeFile(path, bytes + '\n');
  await assert.rejects(readPodWorkflow(path, sha256), /cambió/);
});

test('Pod dispatches 30 seconds only for the exact approved dimensions and binds 720 frames', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-runpod-duration-'));
  const multiDuration = {
    ...workflow,
    profiles: [...workflow.profiles, { width: 960, height: 720, fps: 24, seconds: 30 }],
    graph: { 1: { class_type: 'SyntheticFixture', inputs: { text: '', filename_prefix: '', frame_count: 120 } } },
    bindings: { ...workflow.bindings, frames: ['1', 'frame_count'] },
  };
  const submits = [];
  const gateway = await createPodGateway({
    root, token, workflow: multiDuration, autoStart: false,
    fetchImpl: async (url, request) => {
      if (url.pathname === '/queue') return Response.json({ queue_running: [], queue_pending: [] });
      if (url.pathname === '/system_stats') return Response.json({ devices: [{ type: 'cuda' }] });
      assert.equal(url.pathname, '/prompt');
      const submitted = JSON.parse(request.body);
      submits.push(submitted);
      return Response.json({ prompt_id: submitted.prompt_id });
    },
  });
  t.after(async () => { await gateway.close(); await rm(root, { recursive: true, force: true }); });
  gateway.server.listen(0, '127.0.0.1');
  await once(gateway.server, 'listening');
  const origin = `http://127.0.0.1:${gateway.server.address().port}`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const request = (jobId, params) => fetch(`${origin}/v1/jobs/${jobId}`, {
    method: 'PUT', headers, body: JSON.stringify({ ...fixed, ...params }),
  });
  const status = await fetch(`${origin}/v1/health`, { headers }).then(response => response.json());
  assert.deepEqual(status.profiles, ['1280x720@5s', '960x720@30s']);
  assert.equal((await request(randomUUID(), { seconds: 30 })).status, 422);
  assert.equal((await request(randomUUID(), { width: 960, seconds: 5 })).status, 422);
  assert.equal((await request(randomUUID(), { width: 960, seconds: 31 })).status, 422);
  assert.equal((await request(randomUUID(), { width: 960, seconds: 29.5 })).status, 422);

  const approvedId = randomUUID();
  assert.equal((await request(approvedId, { width: 960, seconds: 30 })).status, 200);
  await gateway.tick();
  assert.equal(submits.length, 1);
  assert.equal(submits[0].prompt_id, approvedId);
  assert.equal(submits[0].prompt['1'].inputs.frame_count, 720);
});

test('Pod rejects duplicate profiles and multiple durations without a frame binding', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-runpod-duration-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixedProfile = workflow.profiles[0];
  await assert.rejects(createPodGateway({
    root, token, workflow: { ...workflow, profiles: [fixedProfile, fixedProfile] },
  }), /duplicado/);
  await assert.rejects(createPodGateway({
    root, token, workflow: { ...workflow, profiles: [fixedProfile, { ...fixedProfile, seconds: 10 }] },
  }), /fotogramas/);
});
