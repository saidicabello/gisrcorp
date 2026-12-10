import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { adaptSqlite } from '../server/database.mjs';
import { createPayments } from '../server/payments.mjs';

const secret = 'payment-test-secret-for-local-tests';
const instant = Date.parse('2026-01-15T12:00:00Z');

async function setup(t) {
  const db = adaptSqlite(new DatabaseSync(':memory:'));
  t.after(() => db.close());
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES ('ana'), ('beto'), ('admin');
    CREATE TABLE credit_grants(user_id TEXT, amount INTEGER, reference TEXT UNIQUE, kind TEXT);
  `);
  let failGrant = false;
  const jobs = {
    async grantCreditsInTransaction(userId, credits, reference, { kind }) {
      await db.prepare('INSERT INTO credit_grants VALUES (?, ?, ?, ?)').run(userId, credits, reference, kind);
      if (failGrant) throw new Error('El abono simulado falló.');
    },
  };
  const payments = await createPayments(db, { jobs, webhookSecret: secret, clock: () => instant });
  const ledger = () => db.prepare('SELECT * FROM credit_grants').all();
  const setGrantFailure = (value) => { failGrant = value; };
  return { db, ledger, payments, setGrantFailure };
}

function eventFor(order, fields = {}) {
  return {
    id: randomUUID(),
    transactionId: `demo-${order.id}`,
    orderId: order.id,
    timestamp: instant / 1000,
    merchantId: 'gisrcorp-demo',
    amountMinor: order.amountMinor,
    currency: order.currency,
    status: 'approved',
    ...fields,
  };
}

function signedEvent(event) {
  const body = Buffer.from(JSON.stringify(event));
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  return [body, `sha256=${signature}`];
}

function createOrder(payments, userId = 'ana', packageId = 'pen-10', idempotencyKey = randomUUID()) {
  return payments.create(userId, { packageId }, idempotencyKey);
}

test('orders take their price from the six active packages and retain the original price version', async (t) => {
  const { db, payments } = await setup(t);
  assert.deepEqual((await payments.packages()).map((entry) => [entry.amountMinor, entry.credits, entry.version]), [
    [1000, 10, 1], [2500, 25, 1], [5000, 52, 1], [10000, 110, 1], [25000, 280, 1], [50000, 575, 1],
  ]);
  const original = await payments.create('ana', { packageId: 'pen-10', amountMinor: 1, credits: 999 }, 'one');
  assert.equal(original.amountMinor, 1000);
  assert.equal(original.credits, 10);
  assert.equal(original.mode, 'demo');
  assert.equal(original.status, 'pending');

  const updated = await payments.setPackagePrice('admin', 'pen-10', { credits: 15, amountMinor: 1200, reason: 'Prueba de tarifa' });
  assert.equal(updated.version, 2);
  const newOrder = await createOrder(payments);
  assert.equal(newOrder.amountMinor, 1200);
  assert.equal(newOrder.credits, 15);
  assert.equal(newOrder.packageVersion, 2);
  assert.deepEqual(await createOrder(payments, 'ana', 'pen-10', 'one'), original);
  assert.deepEqual(await payments.list('ana'), [newOrder, original]);
  const change = await db.prepare('SELECT created_by AS actor, reason FROM payment_package_prices WHERE version = 2').get();
  assert.equal(change.actor, 'admin');
  assert.equal(change.reason, 'Prueba de tarifa');
});

test('idempotency keys are user-scoped and cannot be reused for another package', async (t) => {
  const { payments } = await setup(t);
  const [original, retry] = await Promise.all([
    createOrder(payments, 'ana', 'pen-10', 'same-key'),
    createOrder(payments, 'ana', 'pen-10', 'same-key'),
  ]);
  assert.deepEqual(retry, original);
  await assert.rejects(() => createOrder(payments, 'ana', 'pen-25', 'same-key'), { status: 409, code: 'idempotency_conflict' });
  await assert.rejects(() => createOrder(payments, 'ana', 'pen-10', ''), { status: 400, code: 'invalid_idempotency_key' });
  const other = await createOrder(payments, 'beto', 'pen-25', 'same-key');
  assert.deepEqual(await payments.list('ana'), [original]);
  assert.deepEqual(await payments.list('beto'), [other]);
  assert.notEqual(original.id, other.id);
  await assert.rejects(() => payments.completeDemo('ana', other.id), { code: 'payment_order_not_found', status: 404 });
});

test('simulating approval grants credits once and only to the order owner', async (t) => {
  const { ledger, payments } = await setup(t);
  const order = await createOrder(payments, 'ana', 'pen-50');
  assert.equal((await ledger()).length, 0);
  const [approved, retry] = await Promise.all([
    payments.completeDemo('ana', order.id),
    payments.completeDemo('ana', order.id),
  ]);
  assert.equal(approved.status, 'approved');
  assert.deepEqual(retry, approved);
  assert.deepEqual((await ledger()).map((row) => ({ ...row })), [
    { user_id: 'ana', amount: 52, reference: `payment:${order.id}`, kind: 'purchase' },
  ]);
  assert.deepEqual(await payments.stats(), {
    mode: 'demo', currency: 'PEN', orders: 1, approved: 1, pending: 0, rejected: 0, totalApprovedMinor: 5000, creditsSold: 52,
  });
});

test('rejected and pending orders stay out of confirmed simulation totals', async (t) => {
  const { ledger, payments } = await setup(t);
  const order = await createOrder(payments);
  await createOrder(payments, 'beto');
  const rejected = await payments.completeDemo('ana', order.id, 'rejected');
  assert.equal(rejected.status, 'rejected');
  await assert.rejects(() => payments.completeDemo('ana', order.id), { status: 409, code: 'payment_already_settled' });
  assert.equal((await ledger()).length, 0);
  assert.deepEqual(await payments.stats(), {
    mode: 'demo', currency: 'PEN', orders: 2, approved: 0, pending: 1, rejected: 1, totalApprovedMinor: 0, creditsSold: 0,
  });
});

test('webhook ignores concurrent repeated delivery and additional events for the same transaction', async (t) => {
  const { db, ledger, payments } = await setup(t);
  const order = await createOrder(payments);
  const delivery = signedEvent(eventFor(order));
  const [approved, retry, related] = await Promise.all([
    payments.webhook(...delivery),
    payments.webhook(...delivery),
    payments.webhook(...signedEvent(eventFor(order))),
  ]);
  assert.equal(approved.status, 'approved');
  assert.deepEqual(retry, approved);
  assert.deepEqual(related, approved);
  assert.equal((await ledger()).length, 1);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM payment_webhook_events').get()).count, 2);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM payment_transactions').get()).count, 1);
});

test('webhook rejects invalid signatures, mismatched amount, currency or merchant, and out-of-window events', async (t) => {
  const { ledger, payments } = await setup(t);
  const order = await createOrder(payments);
  const [body, signature] = signedEvent(eventFor(order));
  await assert.rejects(() => payments.webhook(body, '00'.repeat(32)), { status: 401, code: 'invalid_payment_signature' });
  await assert.rejects(() => payments.webhook(Buffer.concat([body, Buffer.from(' ')]), signature), {
    status: 401, code: 'invalid_payment_signature',
  });

  for (const fields of [{ amountMinor: 1 }, { currency: 'USD' }, { merchantId: 'otro-comercio' }]) {
    await assert.rejects(() => payments.webhook(...signedEvent(eventFor(order, fields))), { status: 409, code: 'payment_event_mismatch' });
  }
  for (const timestamp of [instant / 1000 - 301, instant / 1000 + 31]) {
    await assert.rejects(() => payments.webhook(...signedEvent(eventFor(order, { timestamp }))), { status: 400, code: 'stale_payment_event' });
  }
  assert.equal((await ledger()).length, 0);
  assert.equal((await payments.list('ana'))[0].status, 'pending');
});

test('webhook rejects conflicting status and reusing event or transaction identifiers', async (t) => {
  const { ledger, payments } = await setup(t);
  const order = await createOrder(payments);
  const another = await createOrder(payments, 'beto');
  const event = eventFor(order);
  await payments.webhook(...signedEvent(event));
  await assert.rejects(() => payments.webhook(...signedEvent({ ...event, status: 'rejected' })), {
    status: 409, code: 'payment_event_conflict',
  });
  await assert.rejects(() => payments.webhook(...signedEvent(eventFor(order, { status: 'rejected' }))), {
    status: 409, code: 'payment_transaction_conflict',
  });
  await assert.rejects(() => payments.webhook(...signedEvent(eventFor(another, { transactionId: event.transactionId }))), {
    status: 409, code: 'payment_transaction_conflict',
  });
  assert.equal((await ledger()).length, 1);
  assert.equal((await payments.list('beto'))[0].status, 'pending');
});

test('a failed credit grant rolls back the ledger, transaction, order change, and webhook event', async (t) => {
  const { db, ledger, payments, setGrantFailure } = await setup(t);
  const order = await createOrder(payments);
  const delivery = signedEvent(eventFor(order));
  setGrantFailure(true);
  await assert.rejects(() => payments.webhook(...delivery), /El abono simulado falló/);
  assert.equal((await ledger()).length, 0);
  assert.equal((await payments.list('ana'))[0].status, 'pending');
  assert.equal((await db.prepare('SELECT count(*) AS count FROM payment_webhook_events').get()).count, 0);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM payment_transactions').get()).count, 0);

  setGrantFailure(false);
  assert.equal((await payments.webhook(...delivery)).status, 'approved');
  assert.equal((await ledger()).length, 1);
});

test('reconciliation separates requested and approved demo amounts and omits user identifiers', async (t) => {
  const { payments } = await setup(t);
  const order = await createOrder(payments);
  const pending = await createOrder(payments, 'beto', 'pen-25');
  await payments.completeDemo('ana', order.id);

  const [header, ...rows] = (await payments.reconciliationCsv()).trimEnd().split('\r\n');
  assert.equal(header, 'mode,order_id,transaction_id,currency,order_amount_minor,approved_amount_minor,credits_granted,status,recorded_at');
  assert.equal(rows.length, 2);
  assert.ok(rows.includes(`demo,${order.id},demo-${order.id},PEN,1000,1000,10,approved,2026-01-15T12:00:00.000Z`));
  assert.ok(rows.includes(`demo,${pending.id},,PEN,2500,0,0,pending,`));
});
