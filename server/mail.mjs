import { createHash, randomUUID } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';
import { formatEmail, mailContent, mailSubject } from './mail-templates.mjs';
import { createMailTokens } from './mail-tokens.mjs';

const maxAttempts = 5;
const leaseMs = 45_000;
// Resend retains idempotency keys for 24 hours. Stop ambiguous replays within that window.
const retryWindowMs = 20 * 60 * 60 * 1000;
const authKind = { verify: 'verification', reset: 'password_reset' };

const templateKind = row => row.event_key.startsWith('billing-demo:') ? 'billing_demo'
  : row.event_key.startsWith('billing-obligation:') ? 'billing_obligation' : row.kind;

function summary(row) {
  return {
    id: row.id, kind: templateKind(row), subject: mailSubject(templateKind(row)), recipient: row.recipient,
    status: row.status, attempts: row.attempts, createdAt: new Date(row.created_at).toISOString(),
    sentAt: row.sent_at === null ? null : new Date(row.sent_at).toISOString(),
    error: row.last_error,
  };
}

export async function createTransactionalMail(db, { dataDir, tokenKey, provider, vouchers, origin, now = Date.now }) {
  const definition = `
    CREATE TABLE IF NOT EXISTS transactional_mail (
      id TEXT PRIMARY KEY,
      event_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      recipient TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('verification', 'password_reset', 'recharge', 'refund', 'generation', 'security_alert')),
      transport TEXT NOT NULL CHECK (transport IN ('mock', 'resend')),
      context TEXT NOT NULL,
      token_box TEXT,
      expires_at INTEGER,
      status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'simulated', 'accepted', 'failed', 'expired', 'suppressed')),
      created_at INTEGER NOT NULL,
      next_at INTEGER NOT NULL,
      first_attempt_at INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      lease_id TEXT,
      lease_until INTEGER,
      sent_at INTEGER,
      provider_id TEXT,
      last_error TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS transactional_mail_dispatch ON transactional_mail(transport, status, next_at);
    CREATE INDEX IF NOT EXISTS transactional_mail_owner ON transactional_mail(user_id, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS transactional_mail_token_expiry ON transactional_mail(expires_at) WHERE token_box IS NOT NULL;
  `;
  if (db.dialect === 'sqlite') {
    await appTransaction(db,async()=>{
      const before=await db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='transactional_mail'").get();
      if (before && !before.sql.includes("'security_alert'")) {
        const {count}=await db.prepare('SELECT COUNT(*) AS count FROM transactional_mail').get();
        await db.exec('ALTER TABLE transactional_mail RENAME TO transactional_mail_previous');
        await db.exec(definition);
        await db.exec('INSERT INTO transactional_mail SELECT * FROM transactional_mail_previous');
        const restored=await db.prepare('SELECT COUNT(*) AS count FROM transactional_mail').get();
        if (restored.count!==count) throw new Error('La migración de correo no conservó todas las filas.');
        await db.exec('DROP TABLE transactional_mail_previous');
      }
      await db.exec(definition);
    });
  }
  const tokens = createMailTokens(dataDir, tokenKey);
  const findUser = db.prepare('SELECT email, verified_at FROM users WHERE id = ?');
  const insert = db.prepare(`
    INSERT INTO transactional_mail
      (id, event_key, user_id, recipient, kind, transport, context, token_box, expires_at, status, created_at, next_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)
    ON CONFLICT(event_key) DO NOTHING
  `);
  const discardTokenSql = `UPDATE transactional_mail SET token_box = NULL,
    status = CASE WHEN status IN ('queued', 'sending') THEN 'expired' ELSE status END,
    lease_id = NULL, lease_until = NULL
    WHERE token_box IS NOT NULL`;
  const expireTokens = db.prepare(`${discardTokenSql} AND expires_at <= ?`);
  const closeUserTokens = db.prepare(`${discardTokenSql} AND user_id = ? AND kind = ?`);
  const selectReady = db.prepare(`
    SELECT * FROM transactional_mail WHERE transport = ?
      AND ((status = 'queued' AND next_at <= ? AND (expires_at IS NULL OR expires_at > ?))
        OR (status = 'sending' AND lease_until <= ?))
    ORDER BY next_at, id LIMIT 1
  `);
  const claimReady = db.prepare(`
    UPDATE transactional_mail SET status = 'sending', lease_id = ?, lease_until = ?,
      first_attempt_at = COALESCE(first_attempt_at, ?), attempts = attempts + 1
    WHERE id = ? AND status = ? AND attempts = ? RETURNING *
  `);
  const stopReady = db.prepare(`
    UPDATE transactional_mail SET status = ?, lease_id = NULL, lease_until = NULL, last_error = ?
    WHERE id = ? AND status = ? AND attempts = ?
  `);
  const settle = db.prepare(`
    UPDATE transactional_mail SET status = ?, next_at = ?, sent_at = ?, provider_id = ?,
      last_error = ?, lease_id = NULL, lease_until = NULL WHERE id = ? AND lease_id = ? AND status = 'sending'
  `);
  const listOwned = db.prepare(`
    SELECT id, event_key, recipient, kind, status, attempts, created_at, sent_at, last_error
    FROM transactional_mail WHERE user_id = ? AND transport = 'mock' ORDER BY created_at DESC, id DESC LIMIT 40
  `);
  const readOwned = db.prepare("SELECT * FROM transactional_mail WHERE user_id = ? AND id = ? AND transport = 'mock'");

  function allowed(kind, user) {
    return user && (user.verified_at !== null || (provider.mode === 'mock' && kind === 'verification'));
  }

  async function enqueue(userId, eventKey, kind, context = {}, { token, expiresAt = null } = {}) {
    if (!db.isTransaction) throw new Error('El correo debe registrarse dentro de la transacción del evento.');
    const user = await findUser.get(userId);
    if (!allowed(kind, user) || (kind === 'verification' && provider.mode !== 'mock')) return;
    const timestamp = now();
    const id = randomUUID();
    await insert.run(id, eventKey, userId, user.email, kind, provider.mode, JSON.stringify(context),
      token ? tokens.seal(id, token) : null, expiresAt, timestamp, timestamp);
  }

  async function closeAuthToken(userId, purpose) {
    await closeUserTokens.run(userId, authKind[purpose]);
  }

  async function issuedAuthToken(userId, purpose, token, expiresAt) {
    await closeAuthToken(userId, purpose);
    const fingerprint = createHash('sha256').update(token).digest('hex');
    await enqueue(userId, `auth:${purpose}:${fingerprint}`, authKind[purpose], {}, { token, expiresAt });
  }

  async function claim() {
    const ready = (time) => selectReady.get(provider.mode, time, time, time);
    if (!await ready(now())) return;
    return appTransaction(db, async () => {
      const time = now();
      const row = await ready(time);
      if (!row) return;
      if (row.expires_at !== null && row.expires_at <= time) {
        await expireTokens.run(time);
        return;
      }
      const owner = await findUser.get(row.user_id);
      if (!allowed(row.kind, owner) || owner.email !== row.recipient) {
        await stopReady.run('suppressed', 'recipient_not_verified', row.id, row.status, row.attempts);
        return;
      }
      if (row.attempts >= maxAttempts || (row.first_attempt_at !== null && time - row.first_attempt_at >= retryWindowMs)) {
        await stopReady.run('failed', row.last_error ?? 'retry_window_exhausted', row.id, row.status, row.attempts);
        return;
      }
      return claimReady.get(randomUUID(), time + leaseMs, time, row.id, row.status, row.attempts);
    });
  }

  function content(row) {
    const token = row.token_box && row.expires_at > now() ? tokens.open(row.id, row.token_box) : null;
    return mailContent(templateKind(row), JSON.parse(row.context), token);
  }

  async function dispatch(row) {
    let status, error = row.last_error, providerId = null, sentAt = null, next = now();
    try {
      const prepared = content(row);
      if (row.expires_at !== null && !prepared.action) {
        status = 'expired';
      } else {
        const attachment = prepared.voucherId && await vouchers.pdf(row.user_id, prepared.voucherId);
        const result = await provider.send({ to: row.recipient, ...formatEmail(prepared, origin), attachment }, { idempotencyKey: row.id });
        providerId = result.id;
        status = provider.mode === 'mock' ? 'simulated' : 'accepted';
        sentAt = now();
      }
    } catch (cause) {
      error = cause.mailCode ?? 'mail_preparation_failed';
      status = cause.retryable && row.attempts < maxAttempts ? 'queued' : 'failed';
      next = now() + 5000 * (2 ** (row.attempts - 1));
    }
    await settle.run(status, next, sentAt, providerId, error, row.id, row.lease_id);
  }

  let work;
  function tick() {
    if (!work) work = claim().then(row => row && dispatch(row)).finally(() => { work = undefined; });
    return work;
  }

  async function preview(userId, id) {
    const row = await readOwned.get(userId, id);
    if (!row) throw problem(404, 'mail_not_found', 'No se encontró el correo de demostración.');
    return { ...summary(row), ...content(row) };
  }

  return {
    issuedAuthToken, closeAuthToken, tick, close: async () => { await work; },
    prune: () => expireTokens.run(now()),
    recharge: (userId, voucher) => enqueue(userId, `recharge:${voucher.id}`, 'recharge', {
      voucherId: voucher.id, number: voucher.number, amountMinor: voucher.amountMinor, currency: voucher.currency, credits: voucher.credits,
    }),
    billing: (userId, id) => provider.mode === 'mock' && enqueue(userId, 'billing-demo:'+id,'recharge'),
    billingObligation: (userId,id) => provider.mode==='mock' && enqueue(userId,'billing-obligation:'+id,'security_alert'),
    refund: (userId, jobId, credits) => enqueue(userId, `refund:${jobId}`, 'refund', { credits }),
    securityAlert: (id, window) => enqueue(id, 'security:'+id+':'+window, 'security_alert'),
    generation: (userId, jobId) => enqueue(userId, `generation:${jobId}`, 'generation'),
    listDemo: async userId => (await listOwned.all(userId)).map(summary),
    preview,
  };
}
