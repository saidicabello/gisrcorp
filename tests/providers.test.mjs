import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createComfyUiClient } from '../server/providers/comfyui.mjs';
import { createHuggingFaceClient } from '../server/providers/hugging-face.mjs';
import { createMockProvider } from '../server/providers/mock.mjs';
import { createRunPodClient } from '../server/providers/runpod.mjs';

const job = { prompt: 'Un jardín de papel', width: 1280, height: 720, fps: 24, seconds: 5, seed: 2 };
const workflow = {
  id: 'fixture',
  version: '1',
  graph: { 1: { class_type: 'TestNode', inputs: { text: '', frames: 1, mode: 'server-chosen' } } },
  bindings: { prompt: ['1', 'text'], frames: ['1', 'frames'] },
};

test('mock renders a private, self-identifying MP4 and does not overwrite a destination', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gisrcorp-provider-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'private.mp4');
  const mock = createMockProvider();

  await mock.render({ ...job, width: 720, height: 1280 }, output);
  const bytes = await readFile(output);
  assert.ok(bytes.length > 50_000);
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp');
  assert.ok(bytes.includes(Buffer.from('GISRCORP DEMO')));
  assert.ok(!bytes.includes(Buffer.from(job.prompt)));
  if (process.platform !== 'win32') assert.equal((await stat(output)).mode & 0o777, 0o600);

  await assert.rejects(mock.render({ ...job, width: 719 }, output), RangeError);
  await assert.rejects(mock.render(job, output, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  await assert.rejects(mock.render(job, output), { code: 'EEXIST' });
  assert.deepEqual(await readFile(output), bytes);
  assert.deepEqual(await readdir(directory), ['private.mp4']);
});

test('ComfyUI sends only allowed bindings and rejects paths or inactive submission', async () => {
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({ url, request });
    if (url.pathname.endsWith('/prompt')) return Response.json({ prompt_id: 'remote-id' });
    if (url.pathname.endsWith('/view')) {
      return new Response(Buffer.from('xxxxftyptest'), { headers: { 'Content-Type': 'video/mp4' } });
    }
    return Response.json({});
  };
  const config = { url: 'https://worker.example/private', workflow, fetchImpl, token: 'worker-key' };
  const disabled = createComfyUiClient(config);
  await assert.rejects(disabled.submit(job), /autorización/);
  assert.equal(calls.length, 0);

  const client = createComfyUiClient({ ...config, allowSubmission: true });
  assert.deepEqual(await client.submit({ ...job, workflow: { malicious: true } }), {
    id: 'remote-id', workflow: 'fixture', version: '1',
  });
  assert.equal(calls[0].url.pathname, '/private/prompt');
  assert.equal(calls[0].request.headers.Authorization, 'Bearer worker-key');
  assert.equal(calls[0].request.redirect, 'error');
  const submitted = JSON.parse(calls[0].request.body);
  assert.match(submitted.client_id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(submitted.prompt['1'].inputs, { text: job.prompt, frames: 120, mode: 'server-chosen' });
  assert.equal(workflow.graph['1'].inputs.text, '');

  await client.getHistory('remote-id');
  await client.getQueue();
  await client.getSystemStats();
  await client.cancelPending('remote-id');
  assert.deepEqual(calls.slice(1, 5).map(call => call.url.pathname), [
    '/private/history/remote-id', '/private/queue', '/private/system_stats', '/private/queue',
  ]);
  assert.deepEqual(JSON.parse(calls[4].request.body), { delete: ['remote-id'] });

  await assert.rejects(client.getOutput({ filename: '../sample.mp4', type: 'output' }), TypeError);
  await assert.rejects(client.getOutput({ filename: 'sample.mp4', subfolder: '../data', type: 'output' }), TypeError);
  assert.throws(() => client.getHistory('../job'), TypeError);
  assert.throws(() => createComfyUiClient({ ...config, url: 'http://worker.example' }), TypeError);
  assert.throws(() => createComfyUiClient({ ...config, url: 'https://key@worker.example' }), TypeError);
  assert.equal((await client.getOutput({ filename: 'sample.mp4', subfolder: 'safe/videos', type: 'output' })).length, 12);
  assert.equal(calls[5].url.searchParams.get('subfolder'), 'safe/videos');
});

test('ComfyUI bounds output bytes before accepting an MP4', async () => {
  const client = createComfyUiClient({
    url: 'http://127.0.0.1:8188',
    fetchImpl: async () => new Response('', {
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(33 * 1024 * 1024) },
    }),
  });
  await assert.rejects(client.getOutput({ filename: 'sample.mp4', type: 'output' }), /tamaño/);
});

test('RunPod Serverless transport uses the pinned endpoint without sending unapproved input', async () => {
  const calls = [];
  const config = {
    endpointId: 'endpoint-id', apiKey: 'runpod-key', workflow,
    fetchImpl: async (url, request) => {
      calls.push({ url, request });
      return Response.json({ id: 'run-id', status: 'IN_QUEUE' });
    },
  };
  await assert.rejects(createRunPodClient(config).submit(job), /autorización/);
  assert.equal(calls.length, 0);
  const client = createRunPodClient({ ...config, allowSubmission: true });
  assert.equal((await client.submit({ ...job, injectedNode: true })).id, 'run-id');
  await client.status('run-id');
  await client.health();
  await client.cancel('run-id');

  assert.deepEqual(calls.map(call => call.url.href), [
    'https://api.runpod.ai/v2/endpoint-id/run',
    'https://api.runpod.ai/v2/endpoint-id/status/run-id',
    'https://api.runpod.ai/v2/endpoint-id/health',
    'https://api.runpod.ai/v2/endpoint-id/cancel/run-id',
  ]);
  assert.ok(calls.every(call => call.request.headers.Authorization === 'Bearer runpod-key'));
  assert.deepEqual(JSON.parse(calls[0].request.body), {
    input: { workflow: { 1: { class_type: 'TestNode', inputs: { text: job.prompt, frames: 120, mode: 'server-chosen' } } } },
  });
});

test('Hugging Face snapshots paginated file metadata at a pinned revision and caches the snapshot', async () => {
  const commit = 'a'.repeat(40);
  const calls = [];
  const client = createHuggingFaceClient({
    token: 'read-token',
    fetchImpl: async (url, request) => {
      calls.push(url.href);
      assert.equal(request.headers.Authorization, 'Bearer read-token');
      if (url.pathname.includes('/revision/')) {
        return Response.json({ id: 'organization/model', sha: commit, cardData: { license: 'apache-2.0' } });
      }
      assert.match(url.pathname, new RegExp(`/tree/${commit}$`));
      if (url.searchParams.has('cursor')) return Response.json([{ type: 'file', path: 'README.md', size: 55 }]);
      const next = new URL(url);
      next.searchParams.set('cursor', 'next-page');
      return Response.json([
        { type: 'directory', path: 'vendor' },
        { type: 'file', path: 'vendor/video.safetensors', size: 435_398_238, lfs: { oid: 'b'.repeat(64) }, oid: commit },
      ], { headers: { Link: `<${next.href}>; rel="next"` } });
    },
  });

  const result = await client.listFiles('organization/model');
  assert.equal(result.model.revision, commit);
  assert.equal(result.model.reportedRepositoryLicense, 'apache-2.0');
  assert.deepEqual(result.files[0], {
    path: 'vendor/video.safetensors', size: 435_398_238, format: 'safetensors',
    sha256: 'b'.repeat(64), gitBlob: commit, individualLicense: null,
  });
  assert.equal(result.files[1].path, 'README.md');
  result.files.pop();
  const cached = await client.listFiles('organization/model');
  assert.equal(cached.files.length, 2);
  assert.equal(calls.length, 3);
});

test('Hugging Face rejects pagination that would send the read token outside the tree', async () => {
  const calls = [];
  const client = createHuggingFaceClient({
    token: 'read-token',
    fetchImpl: async url => {
      calls.push(url.href);
      if (url.pathname.endsWith('/revision/main')) return Response.json({ id: 'organization/model', sha: 'a'.repeat(40) });
      return Response.json([], { headers: { Link: '<https://other.example/data>; rel="next"' } });
    },
  });
  await assert.rejects(client.listFiles('organization/model'), /mismo árbol/);
  assert.equal(calls.length, 2);
});
