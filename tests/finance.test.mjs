import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { createApp } from '../server/app.mjs';
import { createAuth } from '../server/auth.mjs';
import { appTransaction, openAppDatabase } from '../server/database.mjs';
import { createJobs } from '../server/jobs.mjs';
import { createTransactionalMail } from '../server/mail.mjs';
import { createResendMailProvider } from '../server/mail-provider.mjs';
import { createPayments } from '../server/payments.mjs';
import { runtimeOptions } from '../server/runtime-config.mjs';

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

  async function customer({ deliverVerification = false } = {}) {
    const email = `${randomUUID()}@example.test`;
    const registration = await request('/auth/register', { method: 'POST', data: { email, password, acceptedPolicy: true } });
    assert.equal(registration.status, 201);
    const token = new URL((await registration.json()).verificationPath, origin).searchParams.get('verify');
    if (deliverVerification) await app.mail.tick();
    const session = await request('/auth/verify', { method: 'POST', data: { token } });
    assert.equal(session.status, 200);
    return { email, user: (await session.json()).user, cookie: session.headers.get('set-cookie').split(';')[0] };
  }

  return { app, dataDir, request, customer };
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
  await app.mail.tick();
});

test('the simulated payment, account and video events produce five owner-only email previews', async t => {
  const captured = [];
  const { app, request, customer } = await setup(t, {
    databaseUrl: process.env.GISRCORP_TEST_FINANCE_DATABASE_URL || null,
    provider: { render: (_job, target) => writeFile(target, Buffer.from('0000000c6674797069736f6d', 'hex')) },
    mailProvider: {
      mode: 'mock',
      async send(message, { idempotencyKey }) {
        captured.push(message);
        return { id: `sim-${idempotencyKey}` };
      },
    },
  });
  const { user, email, cookie } = await customer({ deliverVerification: true });
  const other = await customer({ deliverVerification: true });
  const topup = await app.payments.create(user.id, { packageId: 'pen-10' }, randomUUID());
  const approval = () => app.payments.completeDemo(user.id, topup.id);
  await Promise.all([approval(), approval()]);
  const cancelled = await app.jobs.create(user.id, { prompt: 'Un faro al amanecer' }, randomUUID());
  await app.jobs.cancel(user.id, cancelled.id);
  await app.jobs.cancel(user.id, cancelled.id);
  const video = await app.jobs.create(user.id, { prompt: 'Un bosque durante el amanecer' }, randomUUID());
  await app.jobs.tick();
  assert.equal((await app.jobs.get(user.id, video.id)).status, 'completed');
  const reset = (address) => request('/auth/reset/request', { method: 'POST', data: { email: address } });
  assert.deepEqual(await (await reset('unknown@example.test')).json(), { accepted: true });
  assert.deepEqual(await (await reset(email)).json(), { accepted: true });
  for (let count = 0; count < 4; count += 1) await app.mail.tick();

  assert.equal((await request('/mail/demo')).status, 401);
  const { mail } = await (await request('/mail/demo', { cookie })).json();
  assert.deepEqual(mail.map(item => item.kind).sort(), ['generation', 'password_reset', 'recharge', 'refund', 'verification']);
  assert.ok(mail.every(item => item.recipient === email && item.status === 'simulated' && item.attempts === 1 && item.sentAt !== null));
  const details = async kind => (await request(`/mail/demo/${mail.find(item => item.kind === kind).id}`, { cookie })).json();
  const recharge = await details('recharge');
  assert.equal((await request(`/mail/demo/${recharge.id}`, { cookie: other.cookie })).status, 404);
  assert.match(recharge.detail, /sin validez tributaria/);
  assert.equal((await details('verification')).action, undefined);
  assert.match((await details('password_reset')).action.path, /^\/studio\/\?reset=[\w-]{43}$/);
  assert.equal((await details('generation')).action.path, '/studio/#library');
  assert.match((await details('refund')).message, /5 créditos/);
  const [deliveredRecharge] = captured.filter(value => value.to === email && value.attachment);
  const bytes = Buffer.from(await (await request(`/vouchers/${recharge.voucherId}`, { cookie })).arrayBuffer());
  assert.deepEqual(deliveredRecharge.attachment.bytes, bytes);
  assert.match(deliveredRecharge.html, /sin validez tributaria/);
  assert.equal(captured.filter(value => value.to === email).length, 5);
  assert.ok(captured.every(value => [email, other.email].includes(value.to)));

  const token = (await details('password_reset')).action.path.split('=')[1];
  const resetResponse = await request('/auth/reset', { method: 'POST', data: { token, password: 'Synthetic replacement passphrase' } });
  assert.equal(resetResponse.status, 200);
  assert.equal((await request('/mail/demo', { cookie })).status, 401);
  assert.deepEqual(await (await request('/mail/demo', { cookie: other.cookie })).json().then(value => value.mail.map(item => item.kind)), ['verification']);
});

test('the voucher history also covers previously approved payments without generating old emails', async t => {
  const { app, dataDir, request, customer } = await setup(t);
  const { user, cookie } = await customer();
  const db = await openAppDatabase(dataDir, { databaseUrl: null });
  try {
    const jobs = await createJobs(db, { mediaDir: join(dataDir, 'media'), provider: { render() {} } });
    const oldPayments = await createPayments(db, { jobs, webhookSecret: Buffer.alloc(32, 1) });
    const order = await oldPayments.create(user.id, { packageId: 'pen-10' }, randomUUID());
    await oldPayments.completeDemo(user.id, order.id);
  } finally {
    await db.close();
  }
  const history = async () => (await request('/vouchers', { cookie })).json();
  const [visible, duplicate] = await Promise.all([history(), history()]);
  assert.equal(visible.vouchers.length, 1);
  assert.deepEqual(visible, duplicate);
  assert.equal((await request(`/vouchers/${visible.vouchers[0].id}`, { cookie })).status, 200);
  assert.ok((await app.mail.listDemo(user.id)).every(item => item.kind !== 'recharge'));
});

test('mail retry survives reopening the database and two workers claim it only once', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-mail-retry-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let time = Date.now();
  const attempts = [];
  const provider = {
    mode: 'mock',
    async send(message, { idempotencyKey }) {
      attempts.push({ message, idempotencyKey });
      if (attempts.length === 1) throw Object.assign(new Error('temporary'), { mailCode: 'provider_temporary', retryable: true });
      return { id: `mock-${idempotencyKey}` };
    },
  };
  const options = { dataDir, provider, now: () => time };
  const databaseUrl = process.env.GISRCORP_TEST_FINANCE_DATABASE_URL || null;
  const firstDb = await openAppDatabase(dataDir, { databaseUrl });
  const auth = await createAuth(firstDb, { dataDir });
  const email = `${randomUUID()}@example.test`;
  const registration = await auth.register({ email, password, acceptedPolicy: true });
  const token = new URL(registration.verificationPath, 'http://example.test').searchParams.get('verify');
  const ownerId = (await auth.verify({ token })).user.id;
  const first = await createTransactionalMail(firstDb, options);
  await appTransaction(firstDb, async () => {
    await first.refund(ownerId, 'synthetic-job-retry', 5);
    await first.refund(ownerId, 'synthetic-job-retry', 5);
  });
  await first.tick();
  assert.deepEqual((await first.listDemo(ownerId)).map(({ status, error, attempts }) => [status, error, attempts]), [['queued', 'provider_temporary', 1]]);
  await firstDb.close();

  const reopened = await openAppDatabase(dataDir, { databaseUrl });
  const peer = databaseUrl ? await openAppDatabase(dataDir, { databaseUrl }) : reopened;
  const databases = [reopened, peer];
  try {
    const queues = await Promise.all(databases.map(db => createTransactionalMail(db, options)));
    await queues[0].tick();
    assert.equal(attempts.length, 1);
    time += 5000;
    await Promise.all(queues.map(queue => queue.tick()));
    assert.deepEqual((await queues[0].listDemo(ownerId)).map(({ status, attempts }) => [status, attempts]), [['simulated', 2]]);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].idempotencyKey, attempts[1].idempotencyKey);
    assert.ok(attempts.every(({ message }) => message.to === email));

    const [db] = databases;
    await appTransaction(db, () => queues[0].generation(ownerId, 'synthetic-stale-email'));
    await db.prepare('UPDATE users SET verified_at = NULL WHERE id = ?').run(ownerId);
    await queues[0].tick();
    const suppressed = (await queues[0].listDemo(ownerId)).find(item => item.kind === 'generation');
    assert.deepEqual([suppressed.status, suppressed.error, suppressed.attempts], ['suppressed', 'recipient_not_verified', 0]);
    assert.equal(attempts.length, 2);
  } finally {
    await Promise.all([...new Set(databases)].map(db => db.close()));
  }
});

test('the Resend adapter sends an idempotent single-recipient attachment request against a stub', async () => {
  let count = 0;
  const apiKey = 'synthetic_Resend_adapter_key';
  const provider = createResendMailProvider({
    apiKey, from: 'GISRCORP <mail@example.test>',
    async fetchImpl(url, request) {
      count += 1;
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers['Idempotency-Key'], 'fixed-test-id');
      assert.deepEqual(JSON.parse(request.body).to, ['verified@example.test']);
      assert.deepEqual(JSON.parse(request.body).attachments, [{ filename: 'voucher.pdf', content: 'dGVzdA==' }]);
      return count === 1 ? new Response('', { status: 429 }) : Response.json({ id: 'resend-fixture' });
    },
  });
  const message = { to: 'verified@example.test', subject: 'Recarga', text: 'Detalle', html: '<p>Detalle</p>', attachment: {
    filename: 'voucher.pdf', bytes: Buffer.from('test'),
  } };
  const key = { idempotencyKey: 'fixed-test-id' };
  await assert.rejects(provider.send(message, key), { mailCode: 'provider_rate_limit', retryable: true });
  assert.deepEqual(await provider.send(message, key), { id: 'resend-fixture' });
  await assert.rejects(provider.send({ ...message, to: 'bad,verified@example.test' }, key), { mailCode: 'invalid_recipient' });
  assert.equal(count, 2);
  assert.throws(() => runtimeOptions({ VIDEO_PROVIDER: 'mock', MAIL_PROVIDER: 'resend' }), /Resend requiere/);
});
