import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Secret, TOTP } from 'otpauth';
import { transaction } from './database.mjs';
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

export function createAuth(db, { dataDir, onVerify = () => {}, now = Date.now }) {
  db.exec(`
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
  const userById = db.prepare('SELECT * FROM users WHERE id = ?');
  const outbox = resolve(dataDir, 'outbox');

  function discardResetMail(id) {
    rmSync(resolve(outbox, `${id}-reset.json`), { force: true });
  }

  function limit(scope, identifier, maximum, windowMs = 15 * 60 * 1000) {
    const time = now();
    const hits = db.prepare(`
      INSERT INTO auth_rate_windows VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET
        hits = CASE WHEN expires_at <= ? THEN 1 ELSE hits + 1 END,
        expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
      RETURNING hits
    `).get(digest(`${scope}\0${identifier}`), time + windowMs, time, time).hits;
    if (hits > maximum) throw problem(429, 'rate_limited', 'Demasiadas solicitudes. Inténtalo más tarde.');
  }

  function prune() {
    const time = now();
    transaction(db, () => {
      db.prepare('DELETE FROM auth_rate_windows WHERE expires_at <= ?').run(time);
      db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?').run(time);
      const expired = db.prepare('DELETE FROM auth_tokens WHERE expires_at <= ? RETURNING user_id, purpose').all(time);
      for (const record of expired) {
        if (record.purpose === 'reset') discardResetMail(record.user_id);
      }
    });
  }

  function audit(actorId, action) {
    db.prepare('INSERT INTO security_audit VALUES (?, ?, ?, ?)').run(randomUUID(), actorId, action, now());
  }

  function issueToken(userId, purpose) {
    const token = randomBytes(32).toString('base64url');
    db.prepare(`
      INSERT INTO auth_tokens VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, purpose) DO UPDATE SET digest = excluded.digest, expires_at = excluded.expires_at
    `).run(digest(token), userId, purpose, now() + TOKEN_MS);
    return token;
  }

  function consumeToken(token, purpose) {
    if (!validToken(token)) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    const record = db.prepare(`
      DELETE FROM auth_tokens WHERE digest = ? AND purpose = ? AND expires_at > ? RETURNING user_id
    `).get(digest(token), purpose, now());
    if (!record) throw problem(400, 'invalid_token', 'El enlace es inválido o ha vencido.');
    return record.user_id;
  }

  function createSession(user) {
    const session = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO user_sessions VALUES (?, ?, ?)').run(digest(session), user.id, now() + SESSION_MS);
    audit(user.id, 'session_created');
    return { user: publicUser(user), session };
  }

  async function register(input) {
    const { email: suppliedEmail, password, acceptedPolicy } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    if (acceptedPolicy !== true) throw problem(400, 'policy_required', 'Acepta las condiciones de la demostración.');
    limit('register-email', email, 4);
    if (userByEmail.get(email)) {
      throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
    }
    const passwordHash = await hashPassword(password);
    return transaction(db, () => {
      if (userByEmail.get(email)) {
        throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
      }
      const id = randomUUID();
      const time = now();
      db.prepare(`
        INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?, ?, ?, 'customer', ?)
      `).run(id, email, passwordHash, time);
      db.prepare('INSERT INTO policy_acceptances VALUES (?, ?, ?)').run(id, POLICY_ID, time);
      const token = issueToken(id, 'verify');
      return { email, verificationPath: `/studio/?verify=${token}` };
    });
  }

  function verify(input) {
    const { token } = objectBody(input);
    return transaction(db, () => {
      const id = consumeToken(token, 'verify');
      db.prepare('UPDATE users SET verified_at = ? WHERE id = ?').run(now(), id);
      onVerify(id);
      audit(id, 'email_verified_local');
      return createSession(userById.get(id));
    });
  }

  async function passwordUser(input, scope) {
    const { email: suppliedEmail, password, totp } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    limit(scope, email, 8);
    const user = userByEmail.get(email);
    const eligible = typeof password === 'string' && password.length >= 12 && password.length <= 128;
    const matched = await matchesPassword(eligible ? password : '', user?.password_hash ?? dummyPasswordHash);
    if (!matched || !eligible || !user) {
      throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
    }
    return { user, email, totp };
  }

  async function resendVerification(input) {
    const { user, email } = await passwordUser(input, 'verification-email');
    return transaction(db, () => {
      const current = userById.get(user.id);
      if (current?.password_hash !== user.password_hash) {
        throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
      }
      if (current.verified_at !== null) {
        throw problem(409, 'email_already_verified', 'El correo ya fue verificado.');
      }
      return { email, verificationPath: `/studio/?verify=${issueToken(user.id, 'verify')}` };
    });
  }

  async function login(input) {
    const { user, email, totp } = await passwordUser(input, 'login-email');
    if (user.verified_at === null) {
      throw problem(403, 'email_unverified', 'Verifica tu correo antes de iniciar sesión.');
    }
    return transaction(db, () => {
      const current = userById.get(user.id);
      if (current?.password_hash !== user.password_hash) {
        throw problem(401, 'invalid_credentials', 'El correo o la contraseña son incorrectos.');
      }
      if (current.role === 'administrator') {
        const timestamp = now();
        const delta = typeof totp === 'string' && /^\d{6}$/.test(totp) && current.mfa_secret
          ? authenticator(email, Secret.fromBase32(current.mfa_secret)).validate({ token: totp, timestamp, window: 1 })
          : null;
        const step = Math.floor(timestamp / 30_000) + (delta ?? 0);
        if (delta === null || (current.mfa_last_step !== null && step <= current.mfa_last_step)) {
          throw problem(401, 'mfa_required', 'Ingresa un código de autenticación nuevo y válido.');
        }
        db.prepare('UPDATE users SET mfa_last_step = ? WHERE id = ?').run(step, current.id);
      }
      return createSession(current);
    });
  }

  function current(token) {
    if (!validToken(token)) return null;
    const user = db.prepare(`
      SELECT users.* FROM user_sessions JOIN users ON users.id = user_sessions.user_id
      WHERE user_sessions.digest = ? AND expires_at > ?
    `).get(digest(token), now());
    return user ? publicUser(user) : null;
  }

  function logout(token) {
    if (validToken(token)) db.prepare('DELETE FROM user_sessions WHERE digest = ?').run(digest(token));
  }

  function revokeSessions(id, currentToken) {
    db.prepare('DELETE FROM user_sessions WHERE user_id = ? AND digest != ?').run(id, digest(currentToken));
    audit(id, 'other_sessions_revoked');
  }

  function requestReset(input) {
    const { email: suppliedEmail } = objectBody(input);
    const email = normalizeEmail(suppliedEmail);
    limit('reset-email', email, 4);
    const user = userByEmail.get(email);
    if (!user || user.verified_at === null) return;
    const temporary = resolve(outbox, `${randomUUID()}.tmp`);
    transaction(db, () => {
      const token = issueToken(user.id, 'reset');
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
    return transaction(db, () => {
      const id = consumeToken(token, 'reset');
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
      db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(id);
      discardResetMail(id);
      audit(id, 'password_reset');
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
    if (userByEmail.get(email)) throw problem(409, 'email_registered', 'Ya existe una cuenta con este correo electrónico.');
    db.prepare(`
      INSERT INTO users (id,email,password_hash,role,created_at,verified_at,mfa_secret)
      VALUES (?, ?, ?, 'administrator', ?, ?, ?)
    `).run(id, email, passwordHash, time, time, secret.base32);
    audit(id, 'administrator_bootstrapped_locally');
    return authenticator(email, secret).toString();
  }

  function requestPrivacy(id, input) {
    const { action } = objectBody(input);
    if (!['access', 'delete', 'correct'].includes(action)) {
      throw problem(400, 'invalid_action', 'Selecciona una solicitud de acceso, corrección o eliminación.');
    }
    limit('privacy', id, 6, 60 * 60 * 1000);
    const requestId = randomUUID();
    db.prepare('INSERT INTO privacy_requests VALUES (?, ?, ?, ?)').run(requestId, id, action, now());
    return { id: requestId, action, status: 'open' };
  }

  function outstandingPrivacy() {
    return db.prepare('SELECT COUNT(*) AS open FROM privacy_requests').get();
  }

  return {
    register, verify, resendVerification, login, current, logout, revokeSessions, requestReset, reset, createAdministrator,
    requestPrivacy, outstandingPrivacy, audit, limit, prune
  };
}

export const SESSION_SECONDS = SESSION_MS / 1000;
