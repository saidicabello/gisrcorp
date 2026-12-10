import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';

const currency = 'PEN';
const mode = 'demo';
const merchantId = 'gisrcorp-demo';
const maximumEventAge = 300;
const maximumClockSkew = 30;
const maximumEventBytes = 4096;
const maximumPrice = 100_000_000;
const maximumPackageCredits = 1_000_000;

const referencePrices = [
  [10, 10],
  [25, 25],
  [50, 52],
  [100, 110],
  [250, 280],
  [500, 575],
];

const orderColumns = `id, package_id AS "packageId", package_version AS "packageVersion",
  credits, amount_minor AS "amountMinor", currency, status, provider AS mode,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

async function initialize(db, now) {
  if (db.dialect === 'sqlite') await db.exec(`
    CREATE TABLE IF NOT EXISTS payment_package_prices (
      package_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      credits INTEGER NOT NULL CHECK (credits > 0),
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      currency TEXT NOT NULL CHECK (currency = 'PEN'),
      created_at TEXT NOT NULL,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      PRIMARY KEY (package_id, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      idempotency_key TEXT NOT NULL,
      package_id TEXT NOT NULL,
      package_version INTEGER NOT NULL,
      credits INTEGER NOT NULL CHECK (credits > 0),
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      currency TEXT NOT NULL CHECK (currency = 'PEN'),
      provider TEXT NOT NULL CHECK (provider = 'demo'),
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (package_id, package_version) REFERENCES payment_package_prices(package_id, version),
      UNIQUE (user_id, idempotency_key)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS payment_orders_user_date ON payment_orders(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(id),
      provider TEXT NOT NULL CHECK (provider = 'demo'),
      status TEXT NOT NULL CHECK (status IN ('approved', 'rejected')),
      recorded_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES payment_transactions(id),
      order_id TEXT NOT NULL REFERENCES payment_orders(id),
      body_hash TEXT NOT NULL,
      received_at TEXT NOT NULL
    ) STRICT;
  `);
  const seed = db.prepare(`
    INSERT INTO payment_package_prices
      (package_id, version, credits, amount_minor, currency, created_at, reason)
    VALUES (?, 1, ?, ?, ?, ?, 'Tarifa inicial de demostración')
    ON CONFLICT (package_id, version) DO NOTHING
  `);
  await appTransaction(db, async () => {
    for (const [soles, credits] of referencePrices) {
      await seed.run(`pen-${soles}`, credits, soles * 100, currency, now());
    }
  });
}

function signatureFor(rawBody, secret) {
  return createHmac('sha256', secret).update(rawBody).digest();
}

function authenticate(rawBody, signature, secret) {
  if (typeof signature !== 'string' || !/^(sha256=)?[a-f0-9]{64}$/.test(signature)) {
    throw problem(401, 'invalid_payment_signature', 'La firma del evento de pago es inválida.');
  }
  const supplied = Buffer.from(signature.replace(/^sha256=/, ''), 'hex');
  if (!timingSafeEqual(supplied, signatureFor(rawBody, secret))) {
    throw problem(401, 'invalid_payment_signature', 'La firma del evento de pago es inválida.');
  }
}

function isIdentifier(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}

function parseEvent(body, nowSeconds) {
  let event;
  try {
    event = JSON.parse(body);
  } catch {
    throw problem(400, 'invalid_payment_event', 'El evento de pago no contiene JSON válido.');
  }
  if (!event || !isIdentifier(event.id) || !isIdentifier(event.orderId) || !isIdentifier(event.transactionId)
    || !Number.isSafeInteger(event.timestamp) || !Number.isSafeInteger(event.amountMinor)
    || event.amountMinor < 1 || event.amountMinor > maximumPrice
    || !['approved', 'rejected'].includes(event.status)) {
    throw problem(400, 'invalid_payment_event', 'El evento de pago no tiene los campos requeridos.');
  }
  if (event.merchantId !== merchantId || event.currency !== currency) {
    throw problem(409, 'payment_event_mismatch', 'El comercio o la moneda del evento no coincide.');
  }
  if (event.timestamp < nowSeconds - maximumEventAge || event.timestamp > nowSeconds + maximumClockSkew) {
    throw problem(400, 'stale_payment_event', 'El evento de pago está fuera de su ventana de validez.');
  }
  return event;
}

export async function createPayments(db, { jobs, webhookSecret, onApproved = () => {}, clock = Date.now }) {
  if ((typeof webhookSecret !== 'string' && !Buffer.isBuffer(webhookSecret))
    || Buffer.byteLength(webhookSecret) < 32) {
    throw new TypeError('El secreto local de pagos debe tener al menos 32 bytes.');
  }
  const secret = Buffer.from(webhookSecret);
  const now = () => new Date(clock()).toISOString();
  const nowSeconds = () => Math.floor(clock() / 1000);
  await initialize(db, now);

  const selectOrder = db.prepare(`SELECT ${orderColumns} FROM payment_orders WHERE id = ?`);
  const selectOwnOrder = db.prepare(`SELECT ${orderColumns} FROM payment_orders WHERE id = ? AND user_id = ?`);
  const selectOrderByKey = db.prepare(`SELECT ${orderColumns} FROM payment_orders WHERE user_id = ? AND idempotency_key = ?`);
  const orderTieBreak = db.dialect === 'sqlite' ? 'rowid' : 'creation_sequence';
  const selectUsersOrders = db.prepare(`
    SELECT ${orderColumns} FROM payment_orders WHERE user_id = ? ORDER BY created_at DESC, ${orderTieBreak} DESC LIMIT 100
  `);
  const selectOrderOwner = db.prepare('SELECT user_id AS "userId" FROM payment_orders WHERE id = ?');
  const selectPackage = db.prepare(`
    SELECT package_id AS id, version, credits, amount_minor AS "amountMinor", currency
    FROM payment_package_prices WHERE package_id = ? ORDER BY version DESC LIMIT 1
  `);
  const selectPackages = db.prepare(`
    SELECT price.package_id AS id, price.version, price.credits, price.amount_minor AS "amountMinor", price.currency
    FROM payment_package_prices AS price
    JOIN (SELECT package_id, max(version) AS version FROM payment_package_prices GROUP BY package_id) AS active
      ON active.package_id = price.package_id AND active.version = price.version
    ORDER BY price.amount_minor, price.package_id
  `);
  const insertPrice = db.prepare(`
    INSERT INTO payment_package_prices
      (package_id, version, credits, amount_minor, currency, created_at, created_by, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertOrder = db.prepare(`
    INSERT INTO payment_orders (id, user_id, idempotency_key, package_id, package_version,
      credits, amount_minor, currency, provider, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `);
  const selectEvent = db.prepare('SELECT body_hash AS "bodyHash", order_id AS "orderId" FROM payment_webhook_events WHERE id = ?');
  const insertEvent = db.prepare(`
    INSERT INTO payment_webhook_events (id, transaction_id, order_id, body_hash, received_at) VALUES (?, ?, ?, ?, ?)
  `);
  const selectTransaction = db.prepare('SELECT id, status FROM payment_transactions WHERE order_id = ?');
  const selectTransactionOrder = db.prepare('SELECT order_id AS "orderId" FROM payment_transactions WHERE id = ?');
  const insertTransaction = db.prepare(`
    INSERT INTO payment_transactions (id, order_id, provider, status, recorded_at) VALUES (?, ?, ?, ?, ?)
  `);
  const settleOrder = db.prepare(`UPDATE payment_orders SET status = ?, updated_at = ? WHERE id = ?`);

  function packages() {
    return selectPackages.all();
  }

  async function create(userId, input, idempotencyKey) {
    if (!isIdentifier(idempotencyKey)) {
      throw problem(400, 'invalid_idempotency_key', 'Incluye una clave de idempotencia válida.');
    }
    if (!isIdentifier(input?.packageId)) {
      throw problem(400, 'invalid_payment_package', 'Selecciona un paquete de créditos válido.');
    }
    const { packageId } = input;
    return appTransaction(db, async () => {
      const existing = await selectOrderByKey.get(userId, idempotencyKey);
      if (existing) {
        if (existing.packageId !== packageId) {
          throw problem(409, 'idempotency_conflict', 'La clave de idempotencia ya corresponde a otra orden.');
        }
        return existing;
      }
      const price = await selectPackage.get(packageId);
      if (!price) throw problem(404, 'payment_package_not_found', 'No se encontró el paquete de créditos.');
      const id = randomUUID();
      const createdAt = now();
      await insertOrder.run(id, userId, idempotencyKey, packageId, price.version,
        price.credits, price.amountMinor, price.currency, mode, createdAt, createdAt);
      return selectOrder.get(id);
    });
  }

  function list(userId) {
    return selectUsersOrders.all(userId);
  }

  function parseDelivery(rawBody) {
    const event = parseEvent(rawBody, nowSeconds());
    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    return { event, bodyHash };
  }

  async function recordEvent({ event, bodyHash }) {
    // Both entry points hold the database writer lock for replay checks and the credit grant.
    const previousEvent = await selectEvent.get(event.id);
    if (previousEvent) {
      if (previousEvent.bodyHash !== bodyHash) {
        throw problem(409, 'payment_event_conflict', 'El identificador del evento ya se utilizó con otros datos.');
      }
      return selectOrder.get(previousEvent.orderId);
    }

    const order = await selectOrder.get(event.orderId);
    if (!order) throw problem(404, 'payment_order_not_found', 'No se encontró la orden de pago.');
    if (order.amountMinor !== event.amountMinor || order.currency !== event.currency || order.mode !== mode) {
      throw problem(409, 'payment_event_mismatch', 'El importe, la moneda o el proveedor del evento no coincide.');
    }

    const existingTransaction = await selectTransaction.get(order.id);
    const mappedTransaction = await selectTransactionOrder.get(event.transactionId);
    if ((mappedTransaction && mappedTransaction.orderId !== order.id)
      || (existingTransaction && (existingTransaction.id !== event.transactionId || existingTransaction.status !== event.status))) {
      throw problem(409, 'payment_transaction_conflict', 'La transacción entra en conflicto con una transacción registrada.');
    }

    const receivedAt = now();
    if (!existingTransaction) {
      await insertTransaction.run(event.transactionId, order.id, mode, event.status, receivedAt);
      await settleOrder.run(event.status, receivedAt, order.id);
      if (event.status === 'approved') {
        const { userId } = await selectOrderOwner.get(order.id);
        await jobs.grantCreditsInTransaction(userId, order.credits, `payment:${order.id}`, { kind: 'purchase' });
        await onApproved(userId, order.id);
      }
    }
    await insertEvent.run(event.id, event.transactionId, order.id, bodyHash, receivedAt);
    return selectOrder.get(order.id);
  }

  async function webhook(rawBody, signature) {
    if ((!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string')
      || Buffer.byteLength(rawBody) > maximumEventBytes) {
      throw problem(400, 'invalid_payment_event', 'El cuerpo del evento de pago es inválido.');
    }
    authenticate(rawBody, signature, secret);
    const delivery = parseDelivery(rawBody);
    return appTransaction(db, () => recordEvent(delivery));
  }

  async function completeDemo(userId, id, outcome = 'approved') {
    if (!['approved', 'rejected'].includes(outcome)) {
      throw problem(400, 'invalid_demo_outcome', 'Selecciona un resultado de pago de demostración válido.');
    }
    return appTransaction(db, async () => {
      const order = await selectOwnOrder.get(id, userId);
      if (!order) throw problem(404, 'payment_order_not_found', 'No se encontró la orden de pago.');
      if (order.status === outcome) return order;
      if (order.status !== 'pending') {
        throw problem(409, 'payment_already_settled', 'La orden de pago ya tiene un resultado definitivo.');
      }
      const rawBody = JSON.stringify({
        id: randomUUID(),
        orderId: order.id,
        transactionId: `demo-${order.id}`,
        merchantId,
        amountMinor: order.amountMinor,
        currency: order.currency,
        status: outcome,
        timestamp: nowSeconds(),
      });
      return recordEvent(parseDelivery(rawBody));
    });
  }

  async function setPackagePrice(actorId, packageId, input) {
    const { credits, amountMinor, reason } = input ?? {};
    if (!Number.isSafeInteger(credits) || credits < 1 || credits > maximumPackageCredits
      || !Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > maximumPrice
      || typeof reason !== 'string' || reason.trim().length < 3 || reason.trim().length > 300) {
      throw problem(400, 'invalid_package_price', 'Indica créditos, importe entero y un motivo válido.');
    }
    return appTransaction(db, async () => {
      const price = await selectPackage.get(packageId);
      if (!price) throw problem(404, 'payment_package_not_found', 'No se encontró el paquete de créditos.');
      await insertPrice.run(packageId, price.version + 1, credits, amountMinor, price.currency, now(), actorId, reason.trim());
      return selectPackage.get(packageId);
    });
  }

  async function stats() {
    const totals = await db.prepare(`
      SELECT count(*) AS orders,
        count(*) FILTER (WHERE status = 'approved') AS approved,
        count(*) FILTER (WHERE status = 'pending') AS pending,
        count(*) FILTER (WHERE status = 'rejected') AS rejected,
        COALESCE(sum(amount_minor) FILTER (WHERE status = 'approved'), 0) AS "totalApprovedMinor",
        COALESCE(sum(credits) FILTER (WHERE status = 'approved'), 0) AS "creditsSold"
      FROM payment_orders WHERE provider = ? AND currency = ?
    `).get(mode, currency);
    return { mode, currency, ...totals };
  }

  async function reconciliationCsv() {
    const rows = await db.prepare(`
      SELECT o.provider, o.id, t.id AS "transactionId", o.currency, o.amount_minor AS "orderedMinor",
        CASE WHEN t.status = 'approved' THEN o.amount_minor ELSE 0 END AS "approvedMinor",
        CASE WHEN t.status = 'approved' THEN o.credits ELSE 0 END AS "creditsGranted",
        o.status, t.recorded_at AS "recordedAt"
      FROM payment_orders AS o LEFT JOIN payment_transactions AS t ON t.order_id = o.id
      ORDER BY o.created_at, o.id
    `).all();
    const csv = ['mode,order_id,transaction_id,currency,order_amount_minor,approved_amount_minor,credits_granted,status,recorded_at'];
    for (const row of rows) {
      csv.push([row.provider, row.id, row.transactionId ?? '', row.currency, row.orderedMinor,
        row.approvedMinor, row.creditsGranted, row.status, row.recordedAt ?? ''].join(','));
    }
    return `${csv.join('\r\n')}\r\n`;
  }

  return { packages, create, list, completeDemo, webhook, setPackagePrice, stats, reconciliationCsv };
}
