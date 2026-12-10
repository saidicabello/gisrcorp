import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URI } from 'otpauth';
import { createAuth } from '../server/auth.mjs';
import { openAppDatabase } from '../server/database.mjs';

const password = 'gisrcorp-async-test-password';
const email = 'async-auth@example.test';

async function setup(t, options) {
  const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-auth-test-'));
  const db = await openAppDatabase(dataDir, { databaseUrl: null });
  t.after(async () => {
    await db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const auth = await createAuth(db, { dataDir, ...options });
  return { db, auth };
}

function submission(results, failureCode) {
  const success = results.filter(({ status }) => status === 'fulfilled');
  const failures = results.filter(({ status }) => status === 'rejected');
  assert.equal(success.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason.code, failureCode);
  return success[0].value;
}

test('Concurrent registration and verification grant one session after an awaited verification hook', async t => {
  let db;
  let fail = true;
  const setupResult = await setup(t, {
    async onVerify(id) {
      assert.equal(db.isTransaction, true);
      await db.prepare('INSERT INTO verification_effects (user_id) VALUES (?)').run(id);
      if (fail) throw new Error('Failure after asynchronous verification effect');
    }
  });
  db = setupResult.db;
  const { auth } = setupResult;
  await db.exec('CREATE TABLE verification_effects (user_id TEXT NOT NULL REFERENCES users(id)) STRICT');
  const register = () => auth.register({ email, password, acceptedPolicy: true });
  const { verificationPath } = submission(await Promise.allSettled([register(), register()]), 'email_registered');
  const token = new URL(verificationPath, 'http://localhost').searchParams.get('verify');

  await assert.rejects(auth.verify({ token }), /Failure after asynchronous verification effect/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM verification_effects').get()).total, 0);
  assert.equal((await db.prepare('SELECT verified_at FROM users WHERE email = ?').get(email)).verified_at, null);

  fail = false;
  const verify = () => auth.verify({ token });
  const { session, user } = submission(await Promise.allSettled([verify(), verify()]), 'invalid_token');
  assert.equal(user.verified, true);
  assert.deepEqual(await auth.current(session), user);
  assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM verification_effects').get()).total, 1);
});

test('Concurrent administrative sign-ins consume a TOTP code once', async t => {
  const timestamp = 1_800_000_000_000;
  const { auth } = await setup(t, { now: () => timestamp });
  const uri = await auth.createAdministrator({ email, password });
  const totp = URI.parse(uri).generate({ timestamp });
  const login = () => auth.login({ email, password, totp });
  const { session } = submission(await Promise.allSettled([login(), login()]), 'mfa_required');
  assert.equal((await auth.current(session)).role, 'administrator');
});
