import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { createApp } from '../server/app.mjs';

const password = 'Synthetic finance suite passphrase';

async function setup(t, options) {
  const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-finance-'));
  const app = await createApp({ dataDir, databaseUrl: null, runWorker: false, ...options });
  t.after(async () => {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await once(app.server.listen(0, '127.0.0.1'), 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;

  function request(path, { method, data, cookie, key } = {}) {
    const headers = new Headers();
    if (data !== undefined) headers.set('Content-Type', 'application/json');
    if (cookie) headers.set('Cookie', cookie);
    if (key) headers.set('Idempotency-Key', key);
    return fetch(`${origin}/api/v1${path}`, { method, body: JSON.stringify(data), headers });
  }

  async function customer() {
    const email = `${randomUUID()}@example.test`;
    const registration = await request('/auth/register', { method: 'POST', data: { email, password, acceptedPolicy: true } });
    assert.equal(registration.status, 201);
    const token = new URL((await registration.json()).verificationPath, origin).searchParams.get('verify');
    const session = await request('/auth/verify', { method: 'POST', data: { token } });
    assert.equal(session.status, 200);
    return { email, user: (await session.json()).user, cookie: session.headers.get('set-cookie').split(';')[0] };
  }

  return { app, request, customer };
}

test('confirmed recargas produce one private PDF; pending and rejected payments produce none', async t => {
  const { app, request, customer } = await setup(t, { databaseUrl: process.env.GISRCORP_TEST_FINANCE_DATABASE_URL || null });
  const { user, cookie } = await customer();
  const other = await customer();
  async function order() {
    const response = await request('/payments', { method: 'POST', data: { packageId: 'pen-10' }, cookie, key: randomUUID() });
    assert.equal(response.status, 201);
    return (await response.json()).payment;
  }

  const pending = await order();
  const rejected = await order();
  await app.payments.completeDemo(user.id, rejected.id, 'rejected');
  assert.deepEqual(await (await request('/vouchers', { cookie })).json(), { vouchers: [], next: null });

  const approve = () => request(`/payments/${pending.id}/simulate`, { method: 'POST', data: {}, cookie });
  const results = await Promise.all([approve(), approve(), approve()]);
  for (const response of results) {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).payment.status, 'approved');
  }
  const { vouchers, next } = await (await request('/vouchers', { cookie })).json();
  assert.equal(vouchers.length, 1);
  assert.equal(next, null);
  const [voucher] = vouchers;
  assert.match(voucher.number, /^GISR-[\dA-F-]{36}$/);
  assert.ok(Number.isFinite(Date.parse(voucher.recordedAt)));
  assert.deepEqual([voucher.amountMinor, voucher.currency, voucher.concept, voucher.status, voucher.transactionId],
    [1000, 'PEN', 'Recarga de créditos', 'approved', `demo-${pending.id}`]);

  const route = `/vouchers/${voucher.id}`;
  assert.equal((await request(route)).status, 401);
  assert.equal((await request(route, { cookie: other.cookie })).status, 404);
  assert.equal((await request(`/vouchers?before=${voucher.id}`, { cookie: other.cookie })).status, 404);
  const download = await request(route, { cookie });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/pdf');
  assert.equal(download.headers.get('cache-control'), 'private, no-store');
  assert.equal(download.headers.get('content-disposition'), `attachment; filename="${voucher.number}.pdf"`);
  const bytes = Buffer.from(await download.arrayBuffer());
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.equal(doc.getTitle(), `Voucher interno ${voucher.number}`);
  const images = doc.getPage(0).node.Resources().lookup(PDFName.of('XObject'), PDFDict);
  assert.equal(images.keys().length, 1);
  const head = await request(route, { method: 'HEAD', cookie });
  assert.equal(Number(head.headers.get('content-length')), bytes.length);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.deepEqual(Buffer.from(await (await request(route, { cookie })).arrayBuffer()), bytes);
});
