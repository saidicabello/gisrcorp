import { randomUUID } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';
import { renderVoucher, voucherNumber } from './voucher-pdf.mjs';

export const documentId = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const pageSize = 20;

function details(row, id) {
  return {
    id, number: voucherNumber(id), transactionId: row.transactionId, recordedAt: row.recordedAt,
    concept: 'Recarga de créditos', status: 'approved', amountMinor: row.amountMinor,
    currency: row.currency, credits: row.credits, mode: row.mode,
  };
}

export async function createVouchers(db) {
  if (db.dialect === 'sqlite') await db.exec(`
    CREATE TABLE IF NOT EXISTS payment_vouchers (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(id),
      transaction_id TEXT NOT NULL UNIQUE REFERENCES payment_transactions(id),
      pdf BLOB NOT NULL CHECK (length(pdf) BETWEEN 1 AND 65536)
    ) STRICT;
  `);
  const summary = `
    SELECT v.id AS "voucherId", o.id AS "orderId", o.credits, o.amount_minor AS "amountMinor", o.currency,
      t.id AS "transactionId", t.recorded_at AS "recordedAt", o.provider AS mode
    FROM payment_transactions t JOIN payment_orders o ON o.id = t.order_id
    LEFT JOIN payment_vouchers v ON v.order_id = o.id
    WHERE t.status = 'approved'
  `;
  const confirmed = db.prepare(`${summary} AND o.id = ? AND o.user_id = ?`);
  const boundary = db.prepare(`${summary} AND v.id = ? AND o.user_id = ?`);
  const ordered = 'ORDER BY t.recorded_at DESC, t.id DESC LIMIT ?';
  const latest = db.prepare(`${summary} AND o.user_id = ? ${ordered}`);
  const older = db.prepare(`${summary} AND o.user_id = ?
    AND (t.recorded_at < ? OR (t.recorded_at = ? AND t.id < ?)) ${ordered}`);
  const insert = db.prepare('INSERT INTO payment_vouchers (id, order_id, transaction_id, pdf) VALUES (?, ?, ?, ?)');
  const ownedPdf = db.prepare(`
    SELECT v.pdf FROM payment_vouchers v JOIN payment_orders o ON o.id = v.order_id
    WHERE v.id = ? AND o.user_id = ?
  `);

  async function ensure(row) {
    const voucher = details(row, row.voucherId || randomUUID());
    if (!row.voucherId) await insert.run(voucher.id, row.orderId, row.transactionId, await renderVoucher(voucher));
    return voucher;
  }

  async function issueInTransaction(userId, orderId) {
    if (!db.isTransaction) throw new Error('El voucher requiere una confirmación transaccional.');
    const row = await confirmed.get(orderId, userId);
    if (!row) throw new Error('El voucher requiere una transacción aprobada.');
    return ensure(row);
  }

  async function list(userId, before) {
    let readPage = () => latest.all(userId, pageSize + 1);
    if (before !== null && before !== undefined) {
      if (!documentId.test(before)) throw problem(400, 'invalid_voucher_cursor', 'La página de vouchers no es válida.');
      const cursor = await boundary.get(before, userId);
      if (!cursor) throw problem(404, 'voucher_not_found', 'No se encontró el voucher.');
      readPage = () => older.all(userId, cursor.recordedAt, cursor.recordedAt, cursor.transactionId, pageSize + 1);
    }
    async function format(rows) {
      const vouchers = [];
      for (const row of rows.slice(0, pageSize)) vouchers.push(await ensure(row));
      return { vouchers, next: rows.length > pageSize ? vouchers.at(-1).id : null };
    }
    const rows = await readPage();
    // Backfill previously approved transactions under the same writer lock, without notifying old purchases.
    if (rows.slice(0, pageSize).some(row => !row.voucherId)) {
      return appTransaction(db, async () => format(await readPage()));
    }
    return format(rows);
  }

  async function pdf(userId, id) {
    const row = await ownedPdf.get(id, userId);
    if (!row) throw problem(404, 'voucher_not_found', 'No se encontró el voucher.');
    return { filename: `${voucherNumber(id)}.pdf`, bytes: Buffer.from(row.pdf) };
  }

  return { issueInTransaction, list, pdf };
}
