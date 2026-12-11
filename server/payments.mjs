import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { paymentAdapters, paymentIdentifier as isIdentifier } from './payment-adapters.mjs';
import { limaDay } from './control-ledger.mjs';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';
import { commercialVersion, demoPackages, nominalMinor } from './commercial-catalog.mjs';

const currency = 'PEN';
const mode = 'demo';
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

const orders = `payment_orders o LEFT JOIN payment_checkout_sessions s ON s.order_id=o.id
  LEFT JOIN payment_fee_quotes q ON q.order_id=o.id`;
const orderColumns = `o.id, o.package_id AS "packageId", o.package_version AS "packageVersion",
  o.credits, o.amount_minor AS "amountMinor", o.currency, o.status, o.provider AS mode,
  o.created_at AS "createdAt", COALESCE(s.updated_at,o.updated_at) AS "updatedAt",
  COALESCE(s.adapter,'demo') AS provider, COALESCE(s.method,'demo-card') AS method,
  COALESCE(s.state,CASE WHEN o.status='approved' THEN 'confirmed' ELSE o.status END) AS state,
  s.reason, s.expires_at AS "expiresAt", s.external_id AS "externalId", q.estimated_minor AS "estimatedFeeMinor",
  COALESCE((SELECT SUM(a.amount_minor) FROM payment_adjustments a WHERE a.order_id=o.id AND a.kind='refund'
    AND a.state='approved'),0) AS "refundedMinor",
  COALESCE((SELECT SUM(a.amount_minor) FROM payment_adjustments a WHERE a.order_id=o.id AND a.kind='chargeback'
    AND a.state='approved'),0) AS "chargebackMinor",
  (SELECT COUNT(*) FROM payment_adjustments a WHERE a.order_id=o.id AND a.kind='refund'
    AND a.state IN ('requested','requires_review')) AS "refundRequests"`;

async function initialize(db, now, commercialEnabled) {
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
  if (db.dialect === 'sqlite') {
    await db.exec(await readFile(new URL('./postgres/009_payment_engine.sql', import.meta.url), 'utf8'));
  }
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
    if (commercialEnabled) {
      for (const item of demoPackages) await seed.run(item.id, item.credits, item.amountMinor, currency, now());
    }
  });
}

export async function createPayments(db, { jobs, webhookSecret, onApproved = () => {}, onOrder = () => {}, clock = Date.now, commercialEnabled = false, getJobs = () => jobs }) {
  if ((typeof webhookSecret !== 'string' && !Buffer.isBuffer(webhookSecret))
    || Buffer.byteLength(webhookSecret) < 32) {
    throw new TypeError('El secreto local de pagos debe tener al menos 32 bytes.');
  }
  const secret = Buffer.from(webhookSecret);
  const now = () => new Date(clock()).toISOString();
  const adapters = paymentAdapters({ secret, clock });
  await initialize(db, now, commercialEnabled);

  const selectOrder = db.prepare(`SELECT ${orderColumns} FROM ${orders} WHERE o.id = ?`);
  const selectOwnOrder = db.prepare(`SELECT ${orderColumns} FROM ${orders} WHERE o.id = ? AND o.user_id = ?`);
  const selectOrderByKey = db.prepare(`SELECT ${orderColumns} FROM ${orders} WHERE o.user_id = ? AND o.idempotency_key = ?`);
  const orderTieBreak = db.dialect === 'sqlite' ? 'o.rowid' : 'o.creation_sequence';
  const selectUsersOrders = db.prepare(`
    SELECT ${orderColumns} FROM ${orders} WHERE o.user_id = ? ORDER BY o.created_at DESC, ${orderTieBreak} DESC LIMIT 100
  `);
  const selectOrderOwner = db.prepare('SELECT user_id AS "userId" FROM payment_orders WHERE id = ?');
  const session = db.prepare('SELECT * FROM payment_checkout_sessions WHERE order_id=?');
  const openSession = db.prepare(`INSERT INTO payment_checkout_sessions
    (order_id,adapter,method,state,expires_at,updated_at) VALUES (?,?,?,'created',?,?)`);
  const setSession = db.prepare(`UPDATE payment_checkout_sessions
    SET state=?,reason=?,external_id=?,provider_state=?,updated_at=? WHERE order_id=?`);
  const feeRule = db.prepare(`SELECT * FROM payment_fee_rules WHERE adapter=? AND method=? AND currency=?
    AND effective_on<=? ORDER BY effective_on DESC LIMIT 1`);
  const quote = db.prepare('INSERT INTO payment_fee_quotes(order_id,rule_id,estimated_minor) VALUES (?,?,?)');
  const logDelivery = db.prepare(`INSERT INTO payment_delivery_log
    (id,event_id,order_id,adapter,channel,state,code,received_at) VALUES (?,?,?,?,?,?,?,?)`);
  const writeLog = (orderId, adapter, channel, state, code = null, eventId = null) =>
    logDelivery.run(randomUUID(),eventId,orderId,adapter,channel,state,code,now());
  const expired = order => order.expiresAt && order.expiresAt <= now();
  const visible = order => expired(order) && ['created','pending','requires_authentication','authorized'].includes(order.state)
    ? {...order,state:'expired',reason:'expired'} : order;
  const validState = state => ['created','pending','requires_authentication','authorized'].includes(state);
  async function own(userId,id) {
    const order = await selectOwnOrder.get(id,userId);
    if (!order) throw problem(404,'payment_order_not_found','No se encontró la orden de pago.');
    return order;
  }
  function estimate(rule, amount) {
    const base = Math.floor((amount * rule.rate_bps + 5000) / 10000) + rule.fixed_minor;
    return base + Math.floor((base * rule.tax_bps + 5000) / 10000) + rule.additional_minor;
  }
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

  const definitions = new Map(demoPackages.map(item => [item.id, item]));
  async function commercialPackage(price) {
    const item = definitions.get(price.id);
    const row = await db.prepare('SELECT active,plan_json FROM commercial_offer_versions WHERE product_id=? AND version=?')
      .get(price.id,price.version);
    const active = row ? row.active===1 : true;
    const plan = row?.plan_json ? JSON.parse(row.plan_json) : item.plan;
    if (plan) return { ...price, plan: { ...plan, amountMinor: price.amountMinor }, simulated: true, active };
    const bonus = Math.max(0, price.credits - Math.floor(price.amountMinor / nominalMinor[item.creditType]));
    return { ...price, creditType: item.creditType, bonus, approximateVideos: Math.floor(price.credits / 2),
      savedMinor: Math.max(0, price.credits * nominalMinor[item.creditType] - price.amountMinor), simulated: true, active };
  }
  async function packages({ includeInactive = false } = {}) {
    const rows = await selectPackages.all();
    if (!commercialEnabled) return rows;
    const commercial = await Promise.all(rows.filter(row => definitions.has(row.id)).map(commercialPackage));
    return includeInactive ? commercial : commercial.filter(item=>item.active);
  }
  async function packageHistory(packageId) {
    if (!commercialEnabled || !definitions.has(packageId)) throw problem(404,'payment_package_not_found','No se encontró el producto.');
    return db.prepare(`SELECT p.version,p.amount_minor,p.credits,p.created_at,p.reason,COALESCE(v.active,1) AS active
      FROM payment_package_prices p LEFT JOIN commercial_offer_versions v ON v.product_id=p.package_id AND v.version=p.version
      WHERE p.package_id=? ORDER BY p.version DESC LIMIT 30`).all(packageId);
  }
  // SQLite creates these tables with the wallet schema before any HTTP requests arrive.
  const paymentTerms = (id) => db.prepare('SELECT terms_json FROM commercial_payment_terms WHERE order_id=?').get(id);
  async function membershipOrderAvailable(userId) {
    const pending = await db.prepare(`SELECT o.id FROM payment_orders o JOIN payment_checkout_sessions s ON s.order_id=o.id
      WHERE o.user_id=? AND o.package_id LIKE 'membership-%' AND o.status='pending'
        AND s.state NOT IN ('cancelled','expired') AND (s.expires_at>? OR s.provider_state='captured') LIMIT 1`).get(userId, now());
    return !pending && await getJobs().commercial.membershipAvailable(userId);
  }

  async function create(userId, input, idempotencyKey) {
    if (!isIdentifier(idempotencyKey)) {
      throw problem(400, 'invalid_idempotency_key', 'Incluye una clave de idempotencia válida.');
    }
    if (!isIdentifier(input?.packageId)) {
      throw problem(400, 'invalid_payment_package', 'Selecciona un paquete de créditos válido.');
    }
    const { packageId } = input;
    const method = input.method ?? 'demo-card';
    const option = adapters.options().find(item => item.id === method);
    if (!option) throw problem(400,'payment_method_unavailable','El método de pago no está disponible.');
    return appTransaction(db, async () => {
      const existing = await selectOrderByKey.get(userId, idempotencyKey);
      if (existing) {
        if (existing.packageId !== packageId || existing.method !== method) {
          throw problem(409, 'idempotency_conflict', 'La clave de idempotencia ya corresponde a otra orden.');
        }
        await onOrder(existing,userId,input.billing,true);
        return visible(existing);
      }
      const price = await selectPackage.get(packageId);
      if (!price || commercialEnabled && !definitions.has(packageId)) throw problem(404, 'payment_package_not_found', 'No se encontró el paquete de créditos.');
      const terms = commercialEnabled ? await commercialPackage(price) : null;
      if (terms && !terms.active) throw problem(409,'payment_package_unavailable','Esta oferta está pausada.');
      if (terms?.plan && !await membershipOrderAvailable(userId)) {
        throw problem(409,'membership_unavailable','Concluye el pago pendiente o agota el período vigente y sus reservas antes de renovar.');
      }
      const id = randomUUID();
      const createdAt = now();
      await insertOrder.run(id, userId, idempotencyKey, packageId, price.version,
        price.credits, price.amountMinor, price.currency, mode, createdAt, createdAt);
      if (terms) await db.prepare('INSERT INTO commercial_payment_terms(order_id,terms_json) VALUES (?,?)')
        .run(id, JSON.stringify({ ...terms, termsVersion: commercialVersion }));
      await openSession.run(id,option.provider,method,new Date(clock()+30*60_000).toISOString(),createdAt);
      const rule = await feeRule.get(option.provider,method,price.currency,limaDay(new Date(createdAt)));
      if (rule) await quote.run(id,rule.id,estimate(rule,price.amountMinor));
      const created=await selectOrder.get(id);
      await onOrder(created,userId,input.billing,false);
      return created;
    });
  }

  async function list(userId) {
    return (await selectUsersOrders.all(userId)).map(visible);
  }

  async function recordEvent({ event, bodyHash, stale }, channel) {
    const previousEvent = await selectEvent.get(event.id);
    if (previousEvent) {
      if (previousEvent.bodyHash !== bodyHash) {
        throw problem(409, 'payment_event_conflict', 'El identificador del evento ya se utilizó con otros datos.');
      }
      if (channel === 'webhook') await writeLog(previousEvent.orderId,event.adapter,channel,'duplicate',null,event.id);
      return selectOrder.get(previousEvent.orderId);
    }
    if (stale) throw problem(400, 'stale_payment_event', 'El evento de pago está fuera de su ventana de validez.');

    const order = await selectOrder.get(event.orderId);
    if (!order) throw problem(404, 'payment_order_not_found', 'No se encontró la orden de pago.');
    if (order.amountMinor !== event.amountMinor || order.currency !== event.currency || order.provider !== event.adapter) {
      throw problem(409, 'payment_event_mismatch', 'El importe, la moneda o el proveedor del evento no coincide.');
    }
    const checkout = await session.get(order.id);
    const providerState = checkout?.provider_state;
    const beenCaptured = providerState === 'captured';
    if (order.status === 'pending' && (['cancelled','expired'].includes(order.state) || (expired(order) && !beenCaptured))) {
      throw problem(409,'payment_already_settled','La orden de pago caducó o se canceló.');
    }
    if (checkout && (providerState && event.status !== (beenCaptured ? 'approved' : providerState) ||
      checkout.external_id && checkout.external_id !== event.transactionId)) {
      if (order.status !== 'pending') throw problem(409,'payment_transaction_conflict','La transacción entra en conflicto con una transacción registrada.');
      throw problem(409,'payment_provider_state','El proveedor todavía no confirma este resultado.');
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
      if (checkout) await setSession.run(event.status === 'approved' ? 'confirmed' : 'rejected',
        event.status === 'approved' ? null : checkout.reason ?? 'rejected',event.transactionId,
        event.status === 'approved' ? 'captured' : 'rejected',receivedAt,order.id);
      if (event.status === 'approved') {
        const { userId } = await selectOrderOwner.get(order.id);
        const stored = commercialEnabled && await paymentTerms(order.id);
        const terms = stored ? JSON.parse(stored.terms_json) : null;
        await getJobs().grantCreditsInTransaction(userId, order.credits, `payment:${order.id}`, {
          kind: 'purchase', orderId: order.id, creditType: terms?.creditType, membershipPlan: terms?.plan,
          termsVersion: terms?.termsVersion,
        });
        await onApproved(userId, order.id);
      }
    }
    await insertEvent.run(event.id, event.transactionId, order.id, bodyHash, receivedAt);
    await writeLog(order.id,event.adapter,channel,'accepted',null,event.id);
    return selectOrder.get(order.id);
  }

  async function webhook(rawBody, signature) {
    let delivery;
    try {
      delivery = adapters.verify(rawBody,signature);
      return await appTransaction(db, () => recordEvent(delivery,'webhook'));
    } catch (error) {
      const order = delivery && await selectOrder.get(delivery.event.orderId);
      await writeLog(order?.id ?? null,delivery?.event.adapter ?? 'demo','webhook','invalid',
        error.status ? error.code : 'processing_error',delivery?.event.id ?? null);
      throw error;
    }
  }

  async function ensureSession(order) {
    const existing = await session.get(order.id);
    if (existing) return existing;
    await openSession.run(order.id,'demo','demo-card',new Date(clock()+30*60_000).toISOString(),now());
    return session.get(order.id);
  }

  async function start(userId,id) {
    return appTransaction(db,async()=>{
      const order = visible(await own(userId,id));
      if (!validState(order.state)) return order;
      const current = await ensureSession(order);
      if (current.state === 'created') {
        await setSession.run('pending',null,`demo-${order.id}`,'pending',now(),id);
        await writeLog(id,order.provider,'checkout','pending');
      }
      return selectOrder.get(id);
    });
  }

  function finalize(order,checkout) {
    const status = checkout.provider_state === 'captured' ? 'approved' : 'rejected';
    return recordEvent(adapters.confirm({id:randomUUID(),orderId:order.id,adapter:checkout.adapter,
      externalId:checkout.external_id,amountMinor:order.amountMinor,currency:order.currency,status}),'simulator');
  }

  async function completeDemo(userId,id,outcome = 'approved') {
    if (!['approved','rejected','insufficient_funds','security','authentication','authorize','pending','cancelled','expired','disconnect','recover'].includes(outcome)) {
      throw problem(400,'invalid_demo_outcome','Selecciona un resultado de pago de demostración válido.');
    }
    return appTransaction(db,async()=>{
      const order = await own(userId,id);
      if ((outcome !== 'pending' && order.status === outcome) || order.state === outcome || (outcome === 'recover' && order.status !== 'pending')) return order;
      if (!validState(order.state) && order.state !== 'captured') {
        throw problem(409,'payment_already_settled','La orden de pago ya tiene un resultado definitivo.');
      }
      if (outcome === 'authorize' && order.state !== 'requires_authentication') {
        throw problem(409,'payment_provider_state','Inicia el desafío antes de autorizar.');
      }
      if (order.state === 'requires_authentication' && ['approved','disconnect'].includes(outcome)) {
        throw problem(409,'payment_provider_state','Completa la autenticación adicional antes de capturar.');
      }
      const current = await ensureSession(order);
      if (current.provider_state === 'captured') {
        if (outcome === 'recover' || outcome === 'approved') return finalize(order,current);
        if (outcome === 'disconnect') return order;
        throw problem(409,'payment_already_settled','La captura está pendiente de verificación.');
      }
      if (expired(order)) {
        if (outcome === 'recover') return visible(order);
        if (outcome !== 'expired') throw problem(409,'payment_already_settled','La orden de pago caducó.');
      }
      if (outcome === 'recover') return order;
      const next = ({approved:'captured',disconnect:'captured',authentication:'requires_authentication',authorize:'authorized',
        insufficient_funds:'rejected',security:'rejected'})[outcome] ?? outcome;
      if (order.state === 'authorized' && !['captured','cancelled','expired'].includes(next)) {
        throw problem(409,'payment_provider_state','Una autorización vigente no puede retroceder a ese estado.');
      }
      const externalId = current.external_id ?? `demo-${id}`;
      await setSession.run(next,outcome,externalId,next,now(),id);
      if (next === 'rejected' || (next === 'captured' && outcome !== 'disconnect')) {
        return finalize(order,{...current,external_id:externalId,provider_state:next});
      }
      await writeLog(id,order.provider,'simulator',next,outcome);
      return selectOrder.get(id);
    });
  }

  async function detail(userId,id) {
    const order = visible(await own(userId,id));
    return {...order,events:await db.prepare(`SELECT state,code,received_at AS "receivedAt" FROM payment_delivery_log
      WHERE order_id=? AND channel<>'webhook' ORDER BY received_at DESC,id DESC LIMIT 30`).all(id)};
  }

  async function setPackagePrice(actorId, packageId, input, authorize = () => {}) {
    const { amountMinor, reason, active } = input ?? {};
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > maximumPrice
      || (active !== undefined && typeof active !== 'boolean')
      || typeof reason !== 'string' || reason.trim().length < 3 || reason.trim().length > 300) {
      throw problem(400, 'invalid_package_price', 'Indica créditos, importe entero y un motivo válido.');
    }
    async function save() {
      await authorize();
      const price = await selectPackage.get(packageId);
      if (!price || commercialEnabled && !definitions.has(packageId)) throw problem(404, 'payment_package_not_found', 'No se encontró el paquete de créditos.');
      const current = commercialEnabled && await commercialPackage(price);
      let plan = current?.plan;
      let credits = input.credits;
      if (plan) {
        const numberFields = {standard:1000,priority:1000,retentionDays:365,pendingLimit:20,discountBps:2500};
        const proposed = input.plan ?? plan;
        if (Object.entries(numberFields).some(([key,max])=>!Number.isSafeInteger(proposed[key]) || proposed[key]<0 || proposed[key]>max)
            || proposed.standard+proposed.priority<1 || !proposed.retentionDays || !proposed.pendingLimit
            || typeof proposed.preferredSupport!=='boolean') {
          throw problem(400,'invalid_membership_plan','Revisa las asignaciones diarias y beneficios del plan.');
        }
        plan = { ...plan, ...Object.fromEntries(Object.keys(numberFields).map(key=>[key,proposed[key]])),
          preferredSupport: proposed.preferredSupport, version: `${commercialVersion}:${packageId}:${price.version+1}`, amountMinor };
        credits = (plan.standard+plan.priority)*plan.days;
      }
      if (!Number.isSafeInteger(credits) || credits < 1 || credits > maximumPackageCredits) {
        throw problem(400,'invalid_package_price','Indica una cantidad válida de créditos.');
      }
      await insertPrice.run(packageId, price.version + 1, credits, amountMinor, price.currency, now(), actorId, reason.trim());
      if (commercialEnabled) {
        await db.prepare('INSERT INTO commercial_offer_versions(product_id,version,active,plan_json) VALUES (?,?,?,?)')
          .run(packageId,price.version+1,Number(active ?? current.active),plan ? JSON.stringify(plan) : null);
      }
      const revised = await selectPackage.get(packageId);
      return commercialEnabled ? commercialPackage(revised) : revised;
    }
    return db.isTransaction ? save() : appTransaction(db, save);
  }

  async function stats() {
    const totals = await db.prepare(`
      SELECT count(*) AS orders,
        count(*) FILTER (WHERE status = 'approved') AS approved,
        count(*) FILTER (WHERE o.status = 'pending' AND COALESCE(s.state,'pending') NOT IN ('cancelled','expired')
          AND (s.expires_at IS NULL OR s.expires_at>? OR s.state='captured')) AS pending,
        count(*) FILTER (WHERE status = 'rejected') AS rejected,
        COALESCE(sum(amount_minor) FILTER (WHERE status = 'approved'), 0) AS "totalApprovedMinor",
        COALESCE(sum(credits) FILTER (WHERE status = 'approved'), 0) AS "creditsSold"
      FROM payment_orders o LEFT JOIN payment_checkout_sessions s ON s.order_id=o.id WHERE o.provider = ? AND o.currency = ?
    `).get(now(), mode, currency);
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

  return { packages, packageHistory, methods:adapters.options, create, start, list, detail, completeDemo, webhook, setPackagePrice, stats, reconciliationCsv };
}
