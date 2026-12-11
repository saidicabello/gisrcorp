import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createS3MediaStorage } from '../server/media-storage.mjs';

const configuration = {
  endpoint: 'https://storage.example.test', bucket: 'gisrcorp-private', region: 'auto',
  accessKeyId: 'example-local-access-key', secretAccessKey: 'example-local-private-secret', expiresIn: 60,
};
const ids = { jobId: '3dad0204-927c-4804-8237-6959f11b0e3b', attemptId: '68193224-b91a-4a5f-9b9e-722fe209b7ef' };
const key = `results/v1/${ids.jobId}/${ids.attemptId}.mp4`;
const fakeVideo = Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from('ftypisom'), Buffer.from('test footage')]);

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'gisrcorp-media-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'video.mp4');
  await writeFile(path, fakeVideo);
  return { directory, path };
}

function s3Error(httpStatusCode) {
  return Object.assign(new Error(`Simulated S3 status ${httpStatusCode}`), { $metadata: { httpStatusCode } });
}

function mockBucket() {
  const requests = [];
  const objects = new Map();
  const controls = { corrupt: false, putFailure: null, uncertainPut: false, deleteFailure: false };
  const client = {
    async send(command, { abortSignal }) {
      abortSignal.throwIfAborted();
      const operation = command.constructor.name;
      const input = command.input;
      requests.push({ operation, input });
      const current = objects.get(input.Key);
      switch (operation) {
        case 'PutObjectCommand': {
          if (controls.putFailure) throw s3Error(controls.putFailure);
          if (current) throw s3Error(412);
          objects.set(input.Key, { data: Buffer.from(input.Body), contentType: input.ContentType, metadata: input.Metadata });
          if (controls.uncertainPut) throw s3Error(503);
          return {};
        }
        case 'GetObjectCommand': {
          if (!current) throw s3Error(404);
          const bytes = Buffer.from(current.data);
          if (controls.corrupt) bytes[0] ^= 1;
          return {
            Body: Readable.from([bytes.subarray(0, 5), bytes.subarray(5)]), ContentLength: bytes.length,
            ContentType: current.contentType, Metadata: current.metadata,
          };
        }
        case 'DeleteObjectCommand': {
          if (controls.deleteFailure) throw s3Error(503);
          if (!objects.delete(input.Key)) throw s3Error(404);
          return {};
        }
        case 'HeadBucketCommand': return {};
        default: assert.fail(`Unexpected S3 operation ${operation}`);
      }
    },
  };
  return { requests, objects, controls, storage: createS3MediaStorage(configuration, { client }) };
}

test('private S3 write is conditional and a repeat verifies the original using streamed remote bytes', async (t) => {
  const { path } = await fixture(t);
  const { storage, objects, requests } = mockBucket();
  const sha256 = createHash('sha256').update(fakeVideo).digest('hex');
  const result = await storage.publish({ ...ids, path });
  assert.deepEqual(result, { key, bytes: fakeVideo.length, sha256 });
  assert.deepEqual(await storage.publish({ ...ids, path }), result);
  assert.deepEqual(requests.map(request => request.operation),
    ['PutObjectCommand', 'GetObjectCommand', 'PutObjectCommand', 'GetObjectCommand']);
  assert.equal(requests[0].input.IfNoneMatch, '*');
  assert.equal(requests[0].input.CacheControl, 'private, no-store');
  assert.equal(requests[0].input.ACL, undefined);
  assert.equal(requests[0].input.Metadata.sha256, sha256);

  const changed = Buffer.from(fakeVideo);
  changed[0] ^= 1;
  await writeFile(path, changed);
  await assert.rejects(storage.publish({ ...ids, path }), { code: 'MEDIA_INTEGRITY' });
  assert.deepEqual(objects.get(key).data, fakeVideo);
});

test('upload verifies ambiguous writes and rejects corruption even when all remote metadata matches', async (t) => {
  const { path } = await fixture(t);
  const { storage, controls, requests } = mockBucket();
  controls.uncertainPut = true;
  const result = await storage.publish({ ...ids, path });
  assert.equal(result.key, key);
  controls.corrupt = true;
  await assert.rejects(storage.publish({ ...ids, path }), { code: 'MEDIA_INTEGRITY' });

  controls.putFailure = 403;
  const previousRequests = requests.length;
  await assert.rejects(storage.publish({ ...ids, path }), { $metadata: { httpStatusCode: 403 } });
  assert.deepEqual(requests.slice(previousRequests).map(request => request.operation), ['PutObjectCommand']);
});

test('an extension reads a private copy exclusively and discards an invalid source', async t => {
  const { directory, path } = await fixture(t);
  const { storage, controls, objects } = mockBucket();
  const verified = await storage.publish({ ...ids, path });
  const local = join(directory,'source.mp4');
  await storage.read({ ...ids, path:local, ...verified });
  assert.deepEqual(await readFile(local),fakeVideo);
  assert.equal((await stat(local)).mode & 0o777,0o600);
  await assert.rejects(storage.read({ ...ids, path:local, ...verified }),{code:'EEXIST'});
  controls.corrupt=true;
  const invalid=join(directory,'corrupt.mp4');
  await assert.rejects(storage.read({ ...ids, path:invalid, ...verified }),{code:'MEDIA_INTEGRITY'});
  await assert.rejects(stat(invalid),{code:'ENOENT'});
  assert.deepEqual(objects.get(key).data,fakeVideo);
});

test('retention deletion is repeatable, surfaces retryable failures and checks access without writing', async (t) => {
  const { path } = await fixture(t);
  const { storage, controls, requests, objects } = mockBucket();
  await storage.check();
  assert.deepEqual(requests.map(request => request.operation), ['HeadBucketCommand']);
  await storage.publish({ ...ids, path });
  controls.deleteFailure = true;
  await assert.rejects(storage.delete(ids), { $metadata: { httpStatusCode: 503 } });
  assert.ok(objects.has(key));
  controls.deleteFailure = false;
  await storage.delete(ids);
  await storage.delete(ids);
  assert.equal(objects.size, 0);
});

test('real SDK signs one exact HTTPS object, with private cache headers and short expiry', async () => {
  const storage = createS3MediaStorage(configuration);
  assert.equal(storage.origin, configuration.endpoint);
  const inline = new URL(await storage.signRead(ids));
  const attachment = new URL(await storage.signRead({ ...ids, download: true }));
  const head = new URL(await storage.signRead({ ...ids, head: true }));
  for (const url of [inline, attachment, head]) {
    assert.equal(url.origin, configuration.endpoint);
    assert.equal(url.pathname, `/${configuration.bucket}/${key}`);
    assert.equal(url.searchParams.get('X-Amz-Expires'), '60');
    assert.match(url.searchParams.get('X-Amz-Signature'), /^[a-f0-9]{64}$/);
    assert.equal(url.searchParams.get('response-cache-control'), 'private, no-store');
  }
  assert.equal(inline.searchParams.get('response-content-disposition'), 'inline');
  assert.equal(attachment.searchParams.get('response-content-disposition'), `attachment; filename="gisrcorp-${ids.jobId}.mp4"`);
  assert.notEqual(inline.searchParams.get('X-Amz-Signature'), head.searchParams.get('X-Amz-Signature'));
  assert.ok(![inline, attachment, head].some(url => url.href.includes(configuration.secretAccessKey)));
});

test('invalid storage origins and redirect destinations fail closed', async () => {
  for (const endpoint of ['http://storage.example.test', 'https://storage.example.test/path', 'https://user@storage.example.test']) {
    assert.throws(() => createS3MediaStorage({ ...configuration, endpoint }), /origen HTTPS/);
  }
  assert.throws(() => createS3MediaStorage({ ...configuration, expiresIn: 301 }), /vigencia/);
  const storage = createS3MediaStorage(configuration, {
    sign: async () => `https://elsewhere.example.test/${configuration.bucket}/${key}?X-Amz-Expires=60&X-Amz-Signature=forged`,
  });
  await assert.rejects(storage.signRead(ids), /descarga privada/);
  await assert.rejects(storage.signRead({ ...ids, attemptId: '../otro.mp4' }), /identificador/);
});

test('upload rejects symlinks, excess bytes and an aborted caller before any S3 request', async (t) => {
  const { path, directory } = await fixture(t);
  const { storage, requests } = mockBucket();
  const link = join(directory, 'link.mp4');
  await symlink(path, link);
  await assert.rejects(storage.publish({ ...ids, path: link }), { code: 'ELOOP' });
  await assert.rejects(storage.publish({ ...ids, path, signal: AbortSignal.abort() }), { name: 'AbortError' });
  await truncate(path, 50 * 1024 ** 2 + 1);
  await assert.rejects(storage.publish({ ...ids, path }), /tamaño permitido/);
  assert.equal(requests.length, 0);
});
