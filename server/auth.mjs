import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Secret, TOTP } from 'otpauth';
import { appTransaction } from './database.mjs';
import { createMailTokens } from './mail-tokens.mjs';
import { objectBody, problem } from './errors.mjs';

const deriveKey = promisify(scrypt);
const SESSION_MS = 12 * 60 * 60 * 1000;
const TOKEN_MS = 45 * 60 * 1000;
const POLICY_ID = 'demo-2026-12';
const dummyPasswordHash = '00000000000000000000000000000000:' + '0'.repeat(128);

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function validToken(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
}

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    throw problem(400, 'invalid_email', 'Escribe un correo electrónico válido.');
  }
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(email)) {
    throw problem(400, 'invalid_email', 'Escribe un correo electrónico válido.');
  }
  return email;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw problem(400, 'invalid_password', 'La contraseña debe tener entre 12 y 128 caracteres.');
  }
  return password;
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(validatePassword(password), salt, 64);
  return `${salt}:${key.toString('hex')}`;
}

async function matchesPassword(password, saved) {
  const [salt, expected] = saved.split(':');
  const key = await deriveKey(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}

function authenticator(email, secret) {
  return new TOTP({ issuer: 'GISRCORP local', label: email, secret, algorithm: 'SHA1', digits: 6, period: 30 });
}

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role, verified: user.verified_at !== null };
}

export async function createAuth(db, {
  dataDir, onVerify = () => {}, onTokenIssued = () => {}, onTokenClosed = () => {}, consumeRecovery = () => false, now = Date.now, adminTotpKey=process.env.ADMIN_TOTP_KEY,
}) {
  if (db.dialect === 'sqlite') await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer','administrator')),
      verified_at INTEGER,
      mfa_secret TEXT,
      mfa_last_step INTEGER,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS policy_acceptances (
      user_id TEXT NOT NULL REFERENCES users(id),
      version TEXT NOT NULL,
      accepted_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS auth_tokens (
      digest TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
      expires_at INTEGER NOT NULL,
      UNIQUE (user_id, purpose)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_sessions (
      digest TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user ON user_sessions(user_id);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON user_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS auth_rate_windows (
      bucket TEXT PRIMARY KEY,
      hits INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS rate_expiry ON auth_rate_windows(expires_at);
    CREATE TABLE IF NOT EXISTS privacy_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL CHECK (action IN ('access','delete','correct')),
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS privacy_user ON privacy_requests(user_id);
    CREATE TABLE IF NOT EXISTS security_audit (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
  `);

  const userByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  // Serialize account changes without blocking foreign keys that reference the user.
  const lockUser = db.prepare(`SELECT * FROM users WHERE id = ?${db.dialect === 'postgres' ? ' FOR NO KEY UPDATE' : ''}`);
  const outbox = resolve(dataDir, 'outbox');
  let mfaTokens;
  const mfaVault = () => mfaTokens ??= createMailTokens(dataDir,adminTotpKey,'admin-totp.key');
  const mfaPrefix = 'sealed:';

  function discardResetMail(id) {
    rmSync(resolve(outbox, `${id}-reset.json`), { force: true });
  }

  async function limit(scope, identifier, maximum, windowMs = 15 * 60 * 1000) {
    const time = now();
    const { hits } = await db.prepare(`
      INSERT INTO auth_rate_windows VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET
        hits = CASE WHEN auth_rate_windows.expires_at <= ? THEN 1 ELSE auth_rate_windows.hits + 1 END,
        expires_at = CASE WHEN auth_rate_windows.expires_at <= ? THEN excluded.expires_at ELSE auth_rate_windows.expires_at END
      RETURNING hits
    `).get(digest(`${scope}\0${identifier}`), time + windowMs, time, time);
    if (hits > maximum) throw problem(429, 'rate_limited', 'Demasiadas solicitudes. Inténtalo más tarde.');
  }

  async function prune() {
    const time = now();
    await db.prepare('DELETE FROM auth_rate_windows WHERE expires_at <= ?').run(time);
    await db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?').run(time);
    await appTransaction(db, async () => {
      const expired = await db.prepare('DELETE FROM auth_tokens WHERE expires_at <= ? RETURNING user_id, purpose').all(time);
      for (const record of expired) {
        if (record.purpose === 'reset') discardResetMail(record.user_id);
        await onTokenClosed(record.user_id, record.purpose);
      }
    });
  }

  async function audit(actorId, action) {
    await db.prepare('INSERT INTO security_audit VALUES (?, ?, ?, ?)').run(randomUUID(), actorId, action, now());
  }

  async function issueToken(userId, purpose) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = now() + TOKEN_MS;
    await db.prepare(`
      INSERT INTO auth_tokens VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, purpose) DO UPDATE SET digest = excluded.digest, expires_at = excluded.expires_at
    `).run(digest(token), userId, purpose, expiresAt);
    await onTokenIssued(userId, purpose, token, expiresAt);
    return token;
  }

  async function consumeToken(token, purpose) {
    if (!validToken(token)) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    const hash = digest(token);
    const candidate = await db.prepare('SELECT user_id FROM auth_tokens WHERE digest = ? AND purpose = ?').get(hash, purpose);
    const user = candidate && await lockUser.get(candidate.user_id);
    if (!user) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    const record = await db.prepare(`
      DELETE FROM auth_tokens WHERE digest = ? AND purpose = ? AND expires_at > ? RETURNING user_id
    `).get(hash, purpose, now());
    if (!record) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    await onTokenClosed(user.id, purpose);
    return user;
  }

  async function createSession(user) {
    const session = randomBytes(32).toString('base64url');
    await db.prepare('INSERT INTO user_sessions VALUES (?, ?, ?)').run(digest(session), user.id, now() + (user.role === 'administrator' ? 2 * 60 * 60 * 1000 : SESSION_MS));
    await audit(user.id, 'session_created');
    return { user: publicUser(user), session };
  }

  async function register(input) {
    const { email: suppliedEmail, password, acceptedPolicy } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    if (acceptedPolicy !== true) throw problem(400, 'policy_required', 'Acepta las condiciones de la demostración.');
    await limit('register-email', email, 4);
    if (await userByEmail.get(email)) {
      throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
    }
    const passwordHash = await hashPassword(password);
    return appTransaction(db, async () => {
      const id = randomUUID();
      const time = now();
      const inserted = await db.prepare(`
        INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?, ?, ?, 'customer', ?)
        ON CONFLICT(email) DO NOTHING RETURNING id
      `).get(id, email, passwordHash, time);
      if (!inserted) throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
      await db.prepare('INSERT INTO policy_acceptances VALUES (?, ?, ?)').run(id, POLICY_ID, time);
      const token = await issueToken(id, 'verify');
      return { email, verificationPath: `/studio/?verify=${token}` };
    });
  }

  async function verify(input) {
    const { token } = objectBody(input);
    return appTransaction(db, async () => {
      const user = await consumeToken(token, 'verify');
      const verifiedAt = now();
      await db.prepare('UPDATE users SET verified_at = ? WHERE id = ?').run(verifiedAt, user.id);
      await onVerify(user.id);
      await audit(user.id, 'email_verified_local');
      return createSession({ ...user, verified_at: verifiedAt });
    });
  }

  async function passwordUser(input, scope) {
    const { email: suppliedEmail, password, totp } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    await limit(scope, email, 8);
    const user = await userByEmail.get(email);
    const eligible = typeof password === 'string' && password.length >= 12 && password.length <= 128;
    const matched = await matchesPassword(eligible ? password : '', user?.password_hash ?? dummyPasswordHash);
    if (!matched || !eligible || !user) {
      throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
    }
    return { user, email, totp };
  }

  async function resendVerification(input) {
    const { user, email } = await passwordUser(input, 'verification-email');
    return appTransaction(db, async () => {
      const current = await lockUser.get(user.id);
      if (current?.password_hash !== user.password_hash) {
        throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
      }
      if (current.verified_at !== null) {
        throw problem(409, 'email_already_verified', 'El correo ya fue verificado.');
      }
      const token = await issueToken(current.id, 'verify');
      return { email, verificationPath: `/studio/?verify=${token}` };
    });
  }

  async function login(input) {
    const { user, email, totp } = await passwordUser(input, 'login-email');
    if (user.verified_at === null) {
      throw problem(403, 'email_unverified', 'Verifica tu correo antes de iniciar sesión.');
    }
    return appTransaction(db, async () => {
      const current = await lockUser.get(user.id);
      if (current?.password_hash !== user.password_hash) {
        throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
      }
      if (current.role === 'administrator') {
        const recovery = objectBody(input).recovery;
        if (!recovery || !await consumeRecovery(current.id,recovery)) await checkFactor(current,totp);
      }
      return createSession(current);
    });
  }

  async function checkFactor(user, totp) {
    const timestamp = now();
    const secret = user.mfa_secret?.startsWith(mfaPrefix)
      ? mfaVault().open(user.id,user.mfa_secret.slice(mfaPrefix.length)) : user.mfa_secret;
    const delta = typeof totp === 'string' && /^\d{6}$/.test(totp) && secret
      ? authenticator(user.email, Secret.fromBase32(secret)).validate({ token: totp, timestamp, window: 1 }) : null;
    const step = Math.floor(timestamp / 30_000) + (delta ?? 0);
    if (delta === null || (user.mfa_last_step !== null && step <= user.mfa_last_step)) {
      throw problem(401, 'mfa_required', 'Ingresa un código de autenticación nuevo y válido.');
    }
    const sealed = user.mfa_secret.startsWith(mfaPrefix) ? user.mfa_secret : mfaPrefix+mfaVault().seal(user.id,secret);
    await db.prepare('UPDATE users SET mfa_last_step = ?, mfa_secret = ? WHERE id = ?').run(step,sealed,user.id);
  }

  async function stepUp(id,totp) {
    await limit('control-step-up',id,8,60_000);
    return appTransaction(db, async () => {
      const user = await lockUser.get(id);
      if (!user || user.role !== 'administrator' || user.verified_at === null) throw problem(403,'forbidden','Acceso administrativo requerido.');
      await checkFactor(user,totp);
    });
  }

  async function adminSessions(id,currentToken) {
    const rows = await db.prepare('SELECT digest, expires_at FROM user_sessions WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC').all(id,now());
    return rows.map(row => ({id:digest(row.digest),expiresAt:new Date(row.expires_at).toISOString(),current:row.digest === digest(currentToken)}));
  }

  async function revokeAdminSessions(id, selected) {
    if (!selected) return db.prepare('DELETE FROM user_sessions WHERE user_id=?').run(id);
    const rows = await db.prepare('SELECT digest FROM user_sessions WHERE user_id=?').all(id);
    const row = rows.find(row => digest(row.digest) === selected);
    if (!row) throw problem(404,'session_not_found','No se encontró la sesión.');
    return db.prepare('DELETE FROM user_sessions WHERE user_id=? AND digest=?').run(id,row.digest);
  }

  async function current(token) {
    if (!validToken(token)) return null;
    const user = await db.prepare(`
      SELECT users.* FROM user_sessions JOIN users ON users.id = user_sessions.user_id
      WHERE user_sessions.digest = ? AND expires_at > ?
    `).get(digest(token), now());
    return user ? publicUser(user) : null;
  }

  async function logout(token) {
    if (validToken(token)) await db.prepare('DELETE FROM user_sessions WHERE digest = ?').run(digest(token));
  }

  async function revokeSessions(id, currentToken) {
    return appTransaction(db, async () => {
      await lockUser.get(id);
      await db.prepare('DELETE FROM user_sessions WHERE user_id = ? AND digest != ?').run(id, digest(currentToken));
      await audit(id, 'other_sessions_revoked');
    });
  }

  async function requestReset(input) {
    const { email: suppliedEmail } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    await limit('reset-email', email, 4);
    const user = await userByEmail.get(email);
    if (!user || user.verified_at === null) return;
    const temporary = resolve(outbox, `${randomUUID()}.tmp`);
    await appTransaction(db, async () => {
      const current = await lockUser.get(user.id);
      if (!current || current.verified_at === null) return;
      const token = await issueToken(current.id, 'reset');
      mkdirSync(outbox, { recursive: true, mode: 0o700 });
      chmodSync(outbox, 0o700);
      try {
        writeFileSync(temporary, JSON.stringify({ email, path: `/studio/?reset=${token}` }) + '\n', { mode: 0o600, flag: 'wx' });
        renameSync(temporary, resolve(outbox, `${user.id}-reset.json`));
      } finally {
        rmSync(temporary, { force: true });
      }
    });
  }

  async function reset(input) {
    const { token, password } = objectBody(input);
    if (!validToken(token)) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    const passwordHash = await hashPassword(password);
    return appTransaction(db, async () => {
      const { id } = await consumeToken(token, 'reset');
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
      await db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(id);
      await audit(id, 'password_reset');
      discardResetMail(id);
      return id;
    });
  }

  async function createAdministrator(input) {
    const { email: suppliedEmail, password } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    const passwordHash = await hashPassword(password);
    const secret = new Secret({ size: 20 });
    const id = randomUUID();
    const time = now();
    await appTransaction(db, async () => {
      const inserted = await db.prepare(`
        INSERT INTO users (id,email,password_hash,role,created_at,verified_at,mfa_secret)
        VALUES (?, ?, ?, 'administrator', ?, ?, ?)
        ON CONFLICT(email) DO NOTHING RETURNING id
      `).get(id, email, passwordHash, time, time, mfaPrefix+mfaVault().seal(id,secret.base32));
      if (!inserted) throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
      await audit(id, 'administrator_bootstrapped_locally');
    });
    return authenticator(email, secret).toString();
  }

  async function rotateAdministrator(email, password, rotateRecovery) {
    email = normalizeEmail(email);
    const passwordHash = await hashPassword(password);
    const secret = new Secret({ size: 20 });
    const account = await userByEmail.get(email);
    if (!account) throw problem(404, 'administrator_not_found', 'No se encontró la cuenta administrativa.');
    return appTransaction(db, async () => {
      const user = await lockUser.get(account.id);
      if (!user || user.role !== 'administrator' || user.verified_at === null) {
        throw problem(403, 'forbidden', 'La cuenta requiere acceso administrativo verificado.');
      }
      const codes = await rotateRecovery(user.id);
      await db.prepare('UPDATE users SET password_hash=?, mfa_secret=?, mfa_last_step=NULL WHERE id=?')
        .run(passwordHash, mfaPrefix + mfaVault().seal(user.id, secret.base32), user.id);
      await db.prepare('DELETE FROM user_sessions WHERE user_id=?').run(user.id);
      await db.prepare('DELETE FROM auth_tokens WHERE user_id=?').run(user.id);
      await onTokenClosed(user.id, 'reset');
      await onTokenClosed(user.id, 'verify');
      await audit(user.id, 'administrative_credentials_rotated');
      discardResetMail(user.id);
      return { uri: authenticator(email, secret).toString(), codes };
    });
  }

  async function requestPrivacy(id, input) {
    const { action } = objectBody(input);
    if (!['access', 'delete', 'correct'].includes(action)) {
      throw problem(400, 'invalid_action', 'Selecciona una solicitud de acceso, corrección o eliminación.');
    }
    await limit('privacy', id, 6, 60 * 60 * 1000);
    const requestId = randomUUID();
    await db.prepare('INSERT INTO privacy_requests VALUES (?, ?, ?, ?)').run(requestId, id, action, now());
    return { id: requestId, action, status: 'open' };
  }

  async function outstandingPrivacy() {
    const { open } = await db.prepare('SELECT COUNT(*) AS open FROM privacy_requests').get();
    return { open: Number(open) };
  }

  return {
    register, verify, resendVerification, login, current, logout, revokeSessions, requestReset, reset, createAdministrator,
    requestPrivacy, outstandingPrivacy, audit, limit, prune, stepUp, adminSessions, revokeAdminSessions, rotateAdministrator
  };
}

export const SESSION_SECONDS = SESSION_MS / 1000;
