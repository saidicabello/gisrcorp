import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URI } from 'otpauth';
import { createApp } from '../server/app.mjs';
import { createCommercialVideoPolicy } from '../server/commercial-video.mjs';

const password = 'gisrcorp-test-session';
const safeVideo = { prompt: 'Un faro junto al mar durante el amanecer', aspect: '16:9', seconds: 5, seed: 2026 };

async function setup(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-http-test-'));
  const app = await createApp({ databaseUrl: null, dataDir, runWorker: false, ...options });
  t.after(async () => {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await once(app.server.listen(0, '127.0.0.1'), 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;

  function request(path, { method = 'GET', cookie, data, headers = {} } = {}) {
    const options = { method, headers: { ...headers }, redirect: 'manual' };
    if (cookie) options.headers.Cookie = cookie;
    if (data !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
    return fetch(origin + '/api/v1' + path, options);
  }

  return { app, dataDir, origin, request };
}

function sessionFrom(response) {
  return response.headers.get('set-cookie').split(';')[0];
}

async function register(request, email) {
  const response = await request('/auth/register', { method: 'POST', data: { email, password, acceptedPolicy: true } });
  assert.equal(response.status, 201);
  const { verificationPath } = await response.json();
  const token = new URL(verificationPath, 'http://localhost').searchParams.get('verify');
  assert.ok(token);
  return token;
}

async function verifiedAccount(request, email) {
  const token = await register(request, email);
  const response = await request('/auth/verify', { method: 'POST', data: { token } });
  assert.equal(response.status, 200);
  return { cookie: sessionFrom(response), user: (await response.json()).user };
}

test('HTTP storage redirects only the job owner, with distinct signed playback, download and HEAD requests', async t => {
  const endpoint = 'https://bucket.example.test';
  const links = [];
  const mediaStorage = {
    origin: endpoint,
    async publish() { return { sha256: 'a'.repeat(64) }; },
    async signRead(input) {
      links.push(input);
      return `${endpoint}/signed-video?request=${links.length}`;
    },
    async delete() {},
  };
  const provider = {
    render: (_job, path) => writeFile(path, Buffer.from('0000000c6674797069736f6d', 'hex')),
  };
  const { app, request } = await setup(t, { provider, mediaStorage });
  const owner = await verifiedAccount(request, 'clip-owner@example.test');
  const other = await verifiedAccount(request, 'another-viewer@example.test');
  const response = await request('/jobs', {
    method: 'POST', cookie: owner.cookie, data: safeVideo, headers: { 'Idempotency-Key': 'test-private-signed-link' },
  });
  assert.equal(response.status, 201);
  const { id } = await response.json();
  await app.jobs.tick();
  const path = `/jobs/${id}/media`;
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, { cookie: other.cookie })).status, 404);
  assert.equal(links.length, 0);
  for (const [suffix, method, download] of [['', 'GET', false], ['?download=1', 'GET', true], ['', 'HEAD', false]]) {
    const redirect = await request(path + suffix, { method, cookie: owner.cookie });
    assert.equal(redirect.status, 307);
    assert.equal(redirect.headers.get('cache-control'), 'private, no-store');
    assert.equal(new URL(redirect.headers.get('location')).origin, endpoint);
    assert.deepEqual(links.at(-1), { jobId: id, attemptId: links[0].attemptId, download, head: method === 'HEAD' });
  }
});

test('HTTP pilot offers configured HD settings and bars demo identity and payment writes', async t => {
  const videoPolicy = createCommercialVideoPolicy('{"30":1400,"5":200}');
  const { request } = await setup(t, { providerMode: 'runpod-pod', videoPolicy });
  assert.deepEqual(await (await request('/health/ready')).json(), { status: 'ok', mode: 'runpod-pod' });
  const config = await (await request('/config')).json();
  assert.deepEqual(Object.keys(config.dimensions), ['3:4', '4:3', '9:16', '16:9', '1:1']);
  assert.deepEqual(config.durations, [5, 30]);
  const quote = async data => (await request('/quote', { method: 'POST', data })).json();
  const { width, height, amountMinor, credits, currency } = await quote({ aspect: '3:4', seconds: 30 });
  assert.deepEqual([width, height, amountMinor, credits, currency], [720, 960, 1400, 30, 'PEN']);
  assert.equal((await quote({})).amountMinor, 200);
  assert.equal((await quote({ aspect: '3:2', seconds: 5 })).error.code, 'INVALID_VIDEO_SETTINGS');
  assert.equal((await quote({ seconds: 10 })).error.code, 'INVALID_VIDEO_SETTINGS');
  for (const path of ['/auth/register', '/auth/verify', '/auth/verify/resend', '/auth/reset/request', '/auth/reset']) {
    assert.equal((await request(path, { method: 'POST' })).status, 403);
  }
  assert.equal((await request('/payments/webhook/demo', { method: 'POST' })).status, 403);
  assert.deepEqual(await (await request('/packages')).json(), { packages: [] });
});

test('HTTP demo verifies accounts, reserves credits once, renders MP4 and isolates private jobs and payments', { timeout: 90_000 }, async t => {
  const { request, app } = await setup(t, { databaseUrl: process.env.GISRCORP_TEST_HTTP_DATABASE_URL || null });
  assert.equal((await request('/account')).status, 401);
  const customer = await verifiedAccount(request, 'creator@example.test');
  const other = await verifiedAccount(request, 'other@example.test');
  const cookie = customer.cookie;
  assert.equal((await request('/admin/overview', { cookie })).status, 403);
  const quoteResponse = await request('/quote', { method: 'POST', data: { aspect: '9:16', seconds: 5 } });
  assert.equal(quoteResponse.status, 200);
  const quote = await quoteResponse.json();
  assert.deepEqual([quote.width, quote.height, quote.credits, quote.amountMinor, quote.fps], [720, 1280, 5, 500, 24]);
  assert.equal((await request('/quote', { method: 'POST', data: { aspect: '16:9', seconds: 60 } })).status, 400);

  const create = data => request('/jobs', { method: 'POST', cookie, data, headers: { 'Idempotency-Key': 'test-full-job-1' } });
  const made = await create(safeVideo);
  assert.equal(made.status, 201);
  const job = await made.json();
  assert.equal(job.status, 'queued');
  assert.equal((await (await create(safeVideo)).json()).id, job.id);
  assert.equal((await create({ ...safeVideo, seed: 100 })).status, 409);

  const jobPath = '/jobs/' + job.id;
  assert.equal((await request(jobPath, { cookie: other.cookie })).status, 404);
  assert.equal((await request(jobPath + '/media', { cookie: other.cookie })).status, 404);
  assert.equal((await request(jobPath + '/cancel', { cookie: other.cookie, method: 'POST' })).status, 404);
  assert.equal((await request(jobPath + '/media', { cookie })).status, 409);
  const wallet = async () => (await (await request('/account', { cookie })).json()).wallet;
  const balances = async () => {
    const { available, reserved } = await wallet();
    return [available, reserved];
  };
  assert.deepEqual(await balances(), [5, 5]);

  await app.jobs.tick();
  const result = await (await request(jobPath, { cookie })).json();
  assert.equal(result.status, 'completed');
  assert.equal(result.providerMode, 'mock');
  assert.equal(result.resultAvailable, true);
  assert.deepEqual(await balances(), [5, 0]);
  assert.equal((await wallet()).consumed, 5);

  const partial = await request(jobPath + '/media', { cookie, headers: { Range: 'bytes=0-31' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('cache-control'), 'private, no-store');
  assert.equal(Buffer.from(await partial.arrayBuffer()).toString('ascii', 4, 8), 'ftyp');
  assert.equal((await request(jobPath + '/media', { cookie, headers: { Range: 'bytes=-0' } })).status, 416);
  const download = await request(jobPath + '/media?download=1', { cookie, method: 'HEAD' });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  assert.equal((await request(jobPath + '/media', { cookie: other.cookie })).status, 404);
  const report = await request(jobPath + '/report', { cookie, method: 'POST', data: { reason: 'Revisión sintética de la demo' } });
  assert.equal(report.status, 201);
  assert.equal((await request(jobPath, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(jobPath + '/media', { cookie })).status, 404);

  const orderRequest = await request('/payments', {
    method: 'POST', cookie, data: { packageId: 'pen-50', amountMinor: 1 }, headers: { 'Idempotency-Key': 'test-full-payment-1' }
  });
  assert.equal(orderRequest.status, 201);
  const { payment } = await orderRequest.json();
  assert.equal(payment.amountMinor, 5000);
  assert.equal(payment.credits, 52);
  assert.equal(payment.status, 'pending');
  const payPath = `/payments/${payment.id}/simulate`;
  assert.equal((await request(payPath, { method: 'POST', cookie: other.cookie })).status, 404);
  for (let attempt = 0; attempt < 2; attempt++) {
    const paid = await request(payPath, { method: 'POST', cookie });
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).payment.status, 'approved');
  }
  assert.deepEqual(await balances(), [57, 0]);
});

test('Auth enforces policy, origin, one-use verification, reset and session revocation', async t => {
  const { request, dataDir, origin } = await setup(t);
  const email = 'secure@example.test';
  assert.equal((await request('/auth/register', { method: 'POST', data: { email, password } })).status, 400);
  const originalToken = await register(request, email);
  const login = data => request('/auth/login', { method: 'POST', data });
  assert.equal((await login({ email, password })).status, 403);
  const resent = await request('/auth/verify/resend', { method: 'POST', data: { email, password } });
  assert.equal(resent.status, 200);
  const token = new URL((await resent.json()).verificationPath, origin).searchParams.get('verify');
  assert.notEqual(token, originalToken);
  assert.equal((await request('/auth/verify', { method: 'POST', data: { token: originalToken } })).status, 400);

  const verifyData = { method: 'POST', data: { token } };
  assert.equal((await request('/auth/verify', { ...verifyData, headers: { Origin: 'https://other.invalid' } })).status, 403);
  const verified = await request('/auth/verify', { ...verifyData, headers: { Origin: origin } });
  assert.equal(verified.status, 200);
  assert.match(verified.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const firstCookie = sessionFrom(verified);
  assert.equal((await request('/auth/verify', verifyData)).status, 400);
  const laterLogin = await login({ email, password });
  assert.equal(laterLogin.status, 200);
  const current = sessionFrom(laterLogin);
  assert.equal((await request('/auth/revoke', { method: 'POST', cookie: current })).status, 200);
  assert.equal((await request('/account', { cookie: firstCookie })).status, 401);
  assert.equal((await request('/account', { cookie: current })).status, 200);

  const reset = await request('/auth/reset/request', { method: 'POST', data: { email } });
  assert.equal(reset.status, 202);
  assert.deepEqual(await reset.json(), { accepted: true });
  const files = await readdir(join(dataDir, 'outbox'));
  assert.equal(files.length, 1);
  const mail = JSON.parse(await readFile(join(dataDir, 'outbox', files[0]), 'utf8'));
  const resetToken = new URL(mail.path, origin).searchParams.get('reset');
  const newPassword = 'gisrcorp-recovered-password';
  assert.equal((await request('/auth/reset', { method: 'POST', data: { token: resetToken, password: newPassword } })).status, 200);
  assert.equal((await request('/account', { cookie: current })).status, 401);
  assert.equal((await login({ email, password })).status, 401);
  assert.equal((await login({ email, password: newPassword })).status, 200);
  assert.equal((await request('/auth/reset', { method: 'POST', data: { token: resetToken, password } })).status, 400);
});

test('Local administrators require a fresh TOTP and control demo package versions and audit export', async t => {
  let now=Date.now();
  const { app, request } = await setup(t,{authClock:()=>now});
  const email = 'administrator@example.test';
  const uri = await app.auth.createAdministrator({ email, password });
  const otp = URI.parse(uri).generate({timestamp:now});
  const login = data => request('/auth/login', { method: 'POST', data: { email, password, ...data } });
  assert.equal((await login()).status, 401);
  const signedIn = await login({ totp: otp });
  assert.equal(signedIn.status, 200);
  assert.equal((await login({ totp: otp })).status, 401);
  const cookie = sessionFrom(signedIn);
  assert.equal((await request('/admin/overview', { cookie })).status, 200);

  const customer = await verifiedAccount(request, 'moderation-customer@example.test');
  const privacy = await request('/privacy/requests', { method: 'POST', cookie: customer.cookie, data: { action: 'access' } });
  assert.equal(privacy.status, 201);
  assert.equal((await privacy.json()).request.status, 'open');
  const review = await request('/jobs', {
    method: 'POST', cookie: customer.cookie, data: { ...safeVideo, prompt: 'Deepfake ficticio para una prueba de cuarentena' },
    headers: { 'Idempotency-Key': 'test-moderation-1' }
  });
  assert.equal(review.status, 201);
  const flagged = await review.json();
  assert.equal(flagged.status, 'in_review');
  const moderation = '/admin/moderation';
  assert.equal((await request(moderation, { cookie: customer.cookie })).status, 403);
  const queuedReview = await (await request(moderation, { cookie })).json();
  assert.equal(queuedReview.pending[0].id, flagged.id);
  const decision = await request(moderation + '/jobs/' + flagged.id, {
    method: 'POST', cookie, data: { decision: 'reject', reason: 'Decisión sintética de prueba' }
  });
  assert.equal(decision.status, 200);
  assert.equal((await decision.json()).status, 'rejected');

  const input = { credits: 11, amountMinor: 1200, reason: 'Ajuste de prueba' };
  assert.equal((await request('/admin/packages/pen-10',{method:'PATCH',cookie,data:{...input,totp:otp}})).status,401);
  now+=30_000;
  const change = await request('/admin/packages/pen-10', {
    method: 'PATCH', cookie, data: {...input,totp:URI.parse(uri).generate({timestamp:now})}
  });
  assert.equal(change.status, 200);
  assert.equal((await change.json()).package.version, 2);
  const csv = await request('/admin/payments/reconciliation.csv', { cookie });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
});
