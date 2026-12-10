import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inventoryHub } from '../server/providers/inventory-hub.mjs';
import { observeLocalGpu } from '../server/providers/local-agent.mjs';

test('GPU dry run returns a versioned report without opening a connection', async () => {
  const result = await observeLocalGpu({
    agentId: 'gpu-lima',
    token: 'test-key',
    fetchImpl: async () => assert.fail('Dry run attempted a connection'),
  });

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.agentId, 'gpu-lima');
  assert.equal(result.health, 'not_probed');
  assert.equal(result.runtime.architecture, process.arch);
  assert.equal(new Date(result.observedAt).toISOString(), result.observedAt);
  assert.deepEqual(result.devices, []);
  assert.doesNotMatch(JSON.stringify(result), /test-key|127\.0\.0\.1/);
});

test('GPU probe can read local ComfyUI statistics without publishing private system data', async () => {
  const calls = [];
  const result = await observeLocalGpu({
    probe: true,
    url: 'https://localhost:8188/private',
    token: 'test-key',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return Response.json({
        system: { comfyui_version: '0.14.0+internal', hostname: 'private-machine', argv: ['--token=test-key'] },
        devices: [
          { type: 'cuda', index: 0, vram_total: 1000, vram_free: 500, name: 'sensitive-name' },
          { type: 'cpu', vram_free: -1 },
          { type: 'unknown', name: 'ignore' },
        ],
      });
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.href, 'https://localhost:8188/private/system_stats');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-key');
  assert.equal(result.health, 'reachable');
  assert.equal(result.comfyUiVersion, '0.14.0');
  assert.deepEqual(result.devices, [
    { backend: 'cuda', index: 0, vramTotalBytes: 1000, vramFreeBytes: 500 },
    { backend: 'cpu', index: null, vramTotalBytes: null, vramFreeBytes: null },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /test-key|private-machine|sensitive-name|localhost|internal/);
});

test('GPU probe refuses remote or credential-bearing configuration and sanitizes upstream errors', async () => {
  const forbidNetwork = async () => assert.fail('Invalid URL caused a connection');
  await assert.rejects(observeLocalGpu({ probe: true, url: 'https://gpu.example', fetchImpl: forbidNetwork }), /dirección/);
  await assert.rejects(observeLocalGpu({ probe: true, url: 'http://user:key@localhost', fetchImpl: forbidNetwork }), /dirección/);

  const denied = await observeLocalGpu({
    probe: true,
    fetchImpl: async () => new Response('upstream detail that should not be exposed', { status: 401 }),
  });
  assert.equal(denied.reason, 'authentication_required');
  assert.doesNotMatch(JSON.stringify(denied), /upstream detail/);

  const invalid = await observeLocalGpu({
    probe: true, fetchImpl: async () => Response.json({ data: 'unexpected' }),
  });
  assert.equal(invalid.reason, 'invalid_response');
});

test('inventory CLI separates public and private requests and pins the tree to an immutable revision', async () => {
  const calls = [];
  const revision = 'a'.repeat(40);
  const options = {
    env: { GISRCORP_HF_READ_TOKEN: 'hub-read-only' },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.pathname.endsWith('/revision/release-1')) {
        return Response.json({ id: 'owner/repo', sha: revision });
      }
      assert.ok(url.pathname.endsWith(`/tree/${revision}`));
      return Response.json([{ path: 'video.safetensors', type: 'file', size: 1000 }]);
    },
  };

  await assert.rejects(inventoryHub(['owner/repo'], options), /Uso/);
  await assert.rejects(inventoryHub(['--private', 'owner/repo'], { ...options, env: {} }), /READ_TOKEN/);
  assert.equal(calls.length, 0);

  const publicInventory = await inventoryHub(['--public', 'owner/repo', 'release-1'], options);
  const privateInventory = await inventoryHub(['--private', 'owner/repo', 'release-1'], options);
  assert.equal(publicInventory.model.revision, revision);
  assert.equal(publicInventory.files[0].size, 1000);
  assert.deepEqual(privateInventory, publicInventory);
  assert.ok(calls.slice(0, 2).every(call => !Object.hasOwn(call.init.headers, 'Authorization')));
  assert.ok(calls.slice(2).every(call => call.init.headers.Authorization === 'Bearer hub-read-only'));
  assert.doesNotMatch(JSON.stringify(privateInventory), /hub-read-only/);
});
