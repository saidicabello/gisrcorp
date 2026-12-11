import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';
import { commercialVersion } from './commercial-catalog.mjs';

export const allocationDigest = allocation => createHash('sha256').update(JSON.stringify(allocation)).digest('hex');
export const dayMs = 86_400_000;
const types = ['standard', 'priority'];
const insufficient = () => problem(409, 'INSUFFICIENT_CREDITS', 'No hay suficientes créditos del tipo y los orígenes autorizados.');

export async function createCommercialWallet(db, { enabled, now }) {
  if (db.dialect === 'sqlite') {
    const sql = await readFile(new URL('./postgres/012_commercial_wallet.sql', import.meta.url), 'utf8');
    const [tables, upgrades] = sql.split('ALTER TABLE generation_jobs ADD COLUMN credit_type');
    const offers = await readFile(new URL('./postgres/013_commercial_offers.sql', import.meta.url), 'utf8');
    await appTransaction(db, async () => {
      await db.exec(tables);
      const existing = new Set((await db.prepare('PRAGMA table_info(generation_jobs)').all()).map(column => column.name));
      for (const statement of ('ALTER TABLE generation_jobs ADD COLUMN credit_type' + upgrades).trim().split('\n')) {
        const column = /ADD COLUMN (\w+)/.exec(statement)?.[1];
        if (!column || !existing.has(column)) await db.exec(statement.replace('BIGINT', 'INTEGER'));
      }
      await db.exec(offers);
    });
  }
  const mode = db.prepare('SELECT version FROM commercial_mode');
  const setMode = db.prepare('INSERT INTO commercial_mode(version,activated_at) VALUES (?,?)');
  await appTransaction(db, async () => {
    const active = await mode.get();
    if (active && !enabled) throw new Error('La base ya utiliza la cartera comercial simulada. Mantén su configuración habilitada.');
    if (!enabled || active) return;
    const timestamp = now();
    await db.prepare(`INSERT INTO commercial_credit_lots
      (user_id,reference,credit_type,source,acquired_at,starts_at,original,available)
      SELECT user_id,'legacy-opening','standard','legacy',?,?,available,available FROM wallets WHERE available>0`).run(timestamp, timestamp);
    await setMode.run(commercialVersion, timestamp);
  });
  if (!enabled) return null;
  const add = db.prepare(`INSERT INTO commercial_credit_lots(user_id,reference,credit_type,source,
    acquired_at,starts_at,expires_at,order_id,membership_id,day_number,terms_version,original,available)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,reference) DO NOTHING`);

  function grant(userId, reference, credits, { source, creditType = 'standard', orderId = null,
    start = now(), expires = null, membershipId = null, day = null, version = commercialVersion } = {}) {
    return add.run(userId, reference, creditType, source, now(), start, expires, orderId, membershipId, day, version, credits, credits);
  }

  const activeMembership = db.prepare(`SELECT * FROM commercial_memberships WHERE user_id=?1 AND starts_at<=?2
    AND ends_at>?2 AND ended_at IS NULL ORDER BY starts_at DESC LIMIT 1`);
  const active = (userId, timestamp = now()) => activeMembership.get(userId, timestamp);
  const membershipLots = db.prepare('SELECT * FROM commercial_credit_lots WHERE membership_id=? ORDER BY day_number,credit_type');
  const readLots = db.prepare(`SELECT * FROM commercial_credit_lots WHERE user_id=?1 AND credit_type=?2
    AND available>0 AND (expires_at IS NULL OR expires_at>?3) ORDER BY starts_at,acquired_at,reference`);
  const reserveLot = db.prepare(`UPDATE commercial_credit_lots SET available=available-?1,reserved=reserved+?1
    WHERE user_id=?2 AND reference=?3 AND available>=?1`);
  const addAllocation = db.prepare('INSERT INTO commercial_credit_allocations(job_id,user_id,lot_reference,credits) VALUES (?,?,?,?)');
  const readAllocations = db.prepare(`SELECT a.*,l.source,l.credit_type,l.expires_at,l.day_number
    FROM commercial_credit_allocations a JOIN commercial_credit_lots l ON l.user_id=a.user_id AND l.reference=a.lot_reference
    WHERE a.job_id=? ORDER BY l.starts_at,l.reference`);

  async function allocation(userId, quote) {
    const timestamp = now();
    const membership = await active(userId, timestamp);
    const lots = await readLots.all(userId, quote.creditType, timestamp);
    const eligible = [[], [], []];
    for (const lot of lots) {
      if (lot.membership_id) {
        if (lot.membership_id !== membership?.order_id) continue;
        if (lot.starts_at <= timestamp) eligible[0].push(lot);
        else if (quote.allowFuture && (!quote.futureDay || quote.futureDay === lot.day_number)) eligible[1].push(lot);
      } else if (lot.starts_at <= timestamp && (!membership || quote.allowPurchased || lot.source === 'retry')) {
        eligible[2].push(lot);
      }
    }
    let remaining = quote.credits;
    const plan = [];
    for (const lot of eligible.flat()) {
      if (!remaining) break;
      const credits = Math.min(lot.available, remaining);
      plan.push({ reference: lot.reference, source: lot.source, day: lot.day_number, credits, future: lot.starts_at > timestamp });
      remaining -= credits;
    }
    if (remaining) throw insufficient();
    return plan;
  }

  async function reserve(userId, jobId, quote) {
    const selected = await allocation(userId, quote);
    if (quote.expectedAllocation && quote.expectedAllocation !== allocationDigest(selected)) {
      throw problem(409, 'ALLOCATION_CHANGED', 'Cambió el origen de los créditos. Revisa la nueva cotización.');
    }
    for (const item of selected) {
      if (!(await reserveLot.run(item.credits, userId, item.reference)).changes) throw insufficient();
      await addAllocation.run(jobId, userId, item.reference, item.credits);
    }
  }

  const settleLot = db.prepare(`UPDATE commercial_credit_lots SET reserved=reserved-?1,available=available+?2,
    consumed=consumed+?3,reversed=reversed+?4 WHERE user_id=?5 AND reference=?6 AND reserved>=?1`);
  const settleAllocation = db.prepare("UPDATE commercial_credit_allocations SET status=? WHERE job_id=? AND lot_reference=? AND status='reserved'");
  async function settle(job, kind) {
    const allocations = await readAllocations.all(job.id);
    if (!allocations.length && kind === 'refund' && job.price_version !== commercialVersion) {
      await grant(job.user_id, `legacy-refund:${job.id}`, job.credits, { source: 'legacy' });
    }
    const timestamp = now();
    for (const item of allocations) {
      if (!(await settleAllocation.run(kind, job.id, item.lot_reference)).changes) continue;
      const expiredRefund = kind === 'refund' && item.expires_at !== null && item.expires_at <= timestamp;
      if (!(await settleLot.run(item.credits, kind === 'refund' && !expiredRefund ? item.credits : 0,
        kind === 'capture' ? item.credits : 0, expiredRefund ? item.credits : 0, item.user_id, item.lot_reference)).changes) {
        throw new Error('La asignación no tiene una reserva suficiente.');
      }
      if (expiredRefund) await grant(job.user_id, `retry:${job.id}:${item.lot_reference}`, item.credits, {
        source: 'retry', creditType: item.credit_type, start: timestamp, expires: timestamp + dayMs,
      });
    }
  }

  async function membershipAvailable(userId) {
    const current = await active(userId);
    if (!current) return true;
    return (await membershipLots.all(current.order_id)).every(lot => lot.reserved === 0 && (lot.available === 0 || lot.expires_at <= now()));
  }
  const addMembership = db.prepare(`INSERT INTO commercial_memberships(order_id,user_id,plan_id,terms_json,starts_at,ends_at)
    VALUES (?,?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING`);
  const membershipsByOrder = db.prepare('SELECT order_id FROM commercial_memberships WHERE order_id=?');
  const endMembership = db.prepare('UPDATE commercial_memberships SET ended_at=? WHERE order_id=? AND ended_at IS NULL');
  async function activate(userId, orderId, plan) {
    if (await membershipsByOrder.get(orderId)) return;
    if (!await membershipAvailable(userId)) throw problem(409, 'MEMBERSHIP_ACTIVE', 'Agota los créditos de la membresía y espera a que se liquiden sus reservas antes de renovar.');
    const start = now();
    const current = await active(userId, start);
    if (current) await endMembership.run(start, current.order_id);
    await addMembership.run(orderId, userId, plan.id, JSON.stringify(plan), start, start + plan.days * dayMs);
    for (let index = 0; index < plan.days; index++) {
      for (const creditType of types) {
        if (!plan[creditType]) continue;
        await grant(userId, `membership:${orderId}:${index + 1}:${creditType}`, plan[creditType], {
          source: 'membership', creditType, start: start + index * dayMs, expires: start + (index + 1) * dayMs,
          orderId, membershipId: orderId, day: index + 1, version: plan.version,
        });
      }
    }
  }

  // A calendar is a projection of the stored lots. No process grants credits again at midnight.
  async function details(userId) {
    const timestamp = now();
    const lotRows = await db.prepare('SELECT * FROM commercial_credit_lots WHERE user_id=?').all(userId);
    const typesSummary = Object.fromEntries(types.map(type => [type, { available: 0, reserved: 0, future: 0, expired: 0, sources: {} }]));
    for (const lot of lotRows) {
      const bucket = typesSummary[lot.credit_type];
      const source = bucket.sources[lot.source] ??= { available: 0, reserved: 0, future: 0, expired: 0 };
      const field = lot.expires_at !== null && lot.expires_at <= timestamp ? 'expired' : lot.starts_at > timestamp ? 'future' : 'available';
      bucket[field] += lot.available;
      source[field] += lot.available;
      bucket.reserved += lot.reserved;
      source.reserved += lot.reserved;
    }
    const current = await active(userId, timestamp);
    const plan = current && JSON.parse(current.terms_json);
    const calendar = plan && Array.from({ length: plan.days }, (_, index) => ({ day: index + 1,
      start: new Date(current.starts_at + index * dayMs).toISOString(), end: new Date(current.starts_at + (index + 1) * dayMs).toISOString(),
      status: timestamp >= current.starts_at + (index + 1) * dayMs ? 'expired'
        : timestamp < current.starts_at + index * dayMs ? 'future' : 'current', credits: {},
    }));
    if (calendar) {
      for (const lot of lotRows.filter(row => row.membership_id === current.order_id)) {
        const day = calendar[lot.day_number - 1];
        day.credits[lot.credit_type] = { allocated: lot.original, consumed: lot.consumed, reserved: lot.reserved,
          available: day.status === 'expired' ? 0 : lot.available, expired: day.status === 'expired' ? lot.available : 0 };
      }
    }
    if (calendar) for (const day of calendar) {
      const values = Object.values(day.credits);
      day.balanceState = values.some(value=>value.reserved>0) ? 'reserved' : day.status==='expired' ? 'expired'
        : values.every(value=>value.available===0) ? 'exhausted' : values.some(value=>value.consumed>0) ? 'partial' : day.status;
    }
    return { types: typesSummary, membership: current ? { orderId: current.order_id, plan,
      endsAt: new Date(current.ends_at).toISOString(), calendar, eligibleForRenewal: await membershipAvailable(userId) } : null };
  }

  // Refunds must use the purchase lot they belong to. Historical and membership settlements require review.
  const purchaseLot = db.prepare("SELECT available FROM commercial_credit_lots WHERE user_id=? AND order_id=? AND source='purchase'");
  const reverse = db.prepare(`UPDATE commercial_credit_lots SET available=available-?1,reversed=reversed+?1
    WHERE user_id=?2 AND order_id=?3 AND source='purchase' AND available>=?1`);
  return { active, grant, allocation, reserve, settle, membershipAvailable, activate, details, readAllocations,
    refundable: async (userId, orderId, credits) => (await purchaseLot.get(userId, orderId))?.available >= credits,
    reverse: async (userId, orderId, credits) => (await reverse.run(credits, userId, orderId)).changes === 1,
  };
}
