import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createJobs } from '../server/jobs.mjs';

const mp4Header = Buffer.from('000000186674797069736f6d0000020069736f6d61766331', 'hex');
const fakeProvider = { render: (_job, output) => writeFileSync(output, mp4Header, { mode: 0o600 }) };
const scene = { prompt: 'Luz de la mañana sobre los Andes', aspect: '16:9', seconds: 5, seed: 5 };

function fixture(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'gisrcorp-jobs-'));
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('alice'), ('bob');");
  const jobs = createJobs(db, { provider: fakeProvider, mediaDir: directory, retryBaseMs: 0, ...options });
  t.after(async () => {
    await jobs.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { jobs, db, directory };
}

function balance(jobs, userId = 'alice') {
  const { available, reserved } = jobs.wallet(userId);
  return [available, reserved];
}

test('quotes validated 720p aspect presets using integer PEN and credit amounts', (t) => {
  const { jobs } = fixture(t);
  const expected = {
    '16:9': [1280, 720],
    '9:16': [720, 1280],
    '3:2': [1080, 720],
    '2:3': [720, 1080],
    '1:1': [960, 960],
  };
  assert.deepEqual(jobs.config().aspects, Object.keys(expected));
  for (const [aspect, dimensions] of Object.entries(expected)) {
    const quote = jobs.quote({ aspect });
    assert.deepEqual([quote.width, quote.height], dimensions);
    assert.deepEqual([quote.seconds, quote.fps, quote.credits, quote.amountMinor, quote.currency], [5, 24, 5, 500, 'PEN']);
  }
  assert.deepEqual([jobs.quote().width, jobs.quote().height], expected['16:9']);
  assert.throws(() => jobs.quote({ aspect: 'toString' }), { code: 'INVALID_VIDEO_SETTINGS' });
  assert.throws(() => jobs.quote({ seconds: '5' }), { code: 'INVALID_VIDEO_SETTINGS' });
  assert.throws(() => jobs.quote(null), { code: 'INVALID_VIDEO_SETTINGS' });
  assert.throws(() => jobs.create('alice', { ...scene, prompt: '  ' }, 'test-text'), { code: 'INVALID_PROMPT' });
  assert.throws(() => jobs.create('alice', { ...scene, seed: -1 }, 'test-seed'), { code: 'INVALID_SEED' });
  assert.throws(() => jobs.create('alice', { ...scene, width: 1920 }, 'test-size'), { code: 'INVALID_VIDEO_SETTINGS' });
});

test('reservation, idempotent cancellation, and ledger snapshots preserve credit balances', (t) => {
  const { jobs, db } = fixture(t);
  assert.throws(() => jobs.create('alice', scene, 'no-credits'), { code: 'INSUFFICIENT_CREDITS' });
  assert.deepEqual(jobs.list('alice'), []);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM job_moderation_decisions').get().total, 0);

  jobs.grantCredits('alice', 10, 'registration');
  jobs.grantCredits('alice', 10, 'registration');
  jobs.grantCredits('bob', 4, 'registration');
  assert.deepEqual(balance(jobs, 'bob'), [4, 0]);
  assert.throws(() => jobs.grantCredits('alice', 11, 'registration'), { code: 'CREDIT_REFERENCE_CONFLICT' });

  const first = jobs.create('alice', scene, 'reserve-once');
  assert.deepEqual(jobs.create('alice', scene, 'reserve-once'), first);
  assert.deepEqual(balance(jobs), [5, 5]);
  assert.throws(() => jobs.create('alice', { ...scene, seed: 6 }, 'reserve-once'), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.deepEqual(balance(jobs), [5, 5]);
  assert.equal(jobs.cancel('alice', first.id).status, 'cancelled');
  assert.equal(jobs.cancel('alice', first.id).status, 'cancelled');
  assert.deepEqual(balance(jobs), [10, 0]);
  assert.deepEqual(jobs.wallet('alice').ledger.map((entry) => [
    entry.kind, entry.availableDelta, entry.reservedDelta, entry.availableAfter, entry.reservedAfter,
  ]), [
    ['refund', 5, -5, 10, 0],
    ['reserve', -5, 5, 5, 5],
    ['promotion', 10, 0, 10, 0],
  ]);
});

test('a payment grant participates in the caller transaction and rejects unbounded balances', (t) => {
  const { jobs, db } = fixture(t);
  assert.throws(() => jobs.grantCreditsInTransaction('alice', 10, 'payment:01'), /transacción abierta/);
  db.exec('BEGIN IMMEDIATE');
  jobs.grantCreditsInTransaction('alice', 10, 'payment:01', { kind: 'purchase' });
  db.exec('ROLLBACK');
  assert.deepEqual(balance(jobs), [0, 0]);
  assert.deepEqual(jobs.wallet('alice').ledger, []);

  db.exec('BEGIN IMMEDIATE');
  jobs.grantCreditsInTransaction('alice', 25, 'payment:01', { kind: 'purchase' });
  db.exec('COMMIT');
  assert.equal(jobs.wallet('alice').purchased, 25);
  assert.throws(() => jobs.grantCredits('alice', Number.MAX_SAFE_INTEGER, 'big'), { code: 'CREDIT_LIMIT' });
  assert.throws(() => jobs.grantCredits('alice', 1.1, 'fraction'), { code: 'INVALID_CREDIT_GRANT' });
  assert.deepEqual(balance(jobs), [25, 0]);
});

test('a completed render captures only once and its output remains private and removable', async (t) => {
  const { jobs } = fixture(t);
  jobs.grantCredits('alice', 10, 'registration');
  const job = jobs.create('alice', scene, 'complete-once');
  assert.throws(() => jobs.media('alice', job.id), { code: 'RESULT_NOT_AVAILABLE' });
  assert.equal(await jobs.tick(), 1);
  assert.equal(await jobs.tick(), 0);
  assert.equal(jobs.get('alice', job.id).progress, 100);
  assert.equal(jobs.get('alice', job.id).resultAvailable, true);
  assert.throws(() => jobs.cancel('alice', job.id), { code: 'JOB_NOT_CANCELLABLE' });
  const path = jobs.media('alice', job.id);
  assert.ok(existsSync(path));
  for (const method of ['get', 'media', 'cancel', 'remove', 'report']) {
    assert.throws(() => jobs[method]('bob', job.id, 'Reporte de prueba'), { code: 'JOB_NOT_FOUND' });
  }
  assert.deepEqual(jobs.list('bob'), []);
  assert.deepEqual(balance(jobs), [5, 0]);
  assert.equal(jobs.wallet('alice').consumed, 5);
  assert.equal(jobs.stats().generatedSeconds, 5);
  assert.deepEqual(jobs.remove('alice', job.id), { id: job.id, deleted: true });
  assert.deepEqual(jobs.remove('alice', job.id), { id: job.id, deleted: true });
  assert.ok(!existsSync(path));
  assert.deepEqual(jobs.list('alice'), []);
  assert.throws(() => jobs.create('alice', scene, 'complete-once'), { code: 'JOB_REMOVED' });
  assert.equal(jobs.wallet('alice').consumed, 5);
});

test('provider failures and invalid media retry within budget before refunding exactly once', async (t) => {
  let renders = 0;
  const { jobs, db } = fixture(t, { maxAttempts: 2, provider: {
    render(_job, output) {
      renders += 1;
      if (renders === 1) throw new Error('error simulado');
      writeFileSync(output, 'invalid video');
    },
  } });
  jobs.grantCredits('alice', 10, 'registration');
  const job = jobs.create('alice', scene, 'retry-twice');
  assert.equal(await jobs.tick(), 1);
  assert.equal(jobs.get('alice', job.id).status, 'queued');
  assert.deepEqual(balance(jobs), [5, 5]);
  assert.equal(await jobs.tick(), 1);
  assert.deepEqual(
    [jobs.get('alice', job.id).status, jobs.get('alice', job.id).failureCode, jobs.get('alice', job.id).attemptCount],
    ['failed', 'invalid_media', 2],
  );
  assert.equal(await jobs.tick(), 0);
  assert.deepEqual(balance(jobs), [10, 0]);
  assert.equal(jobs.wallet('alice').refunded, 5);
  assert.deepEqual(
    db.prepare('SELECT status, failure_code FROM generation_attempts ORDER BY number').all().map((row) => Object.values(row)),
    [['failed', 'provider_failed'], ['failed', 'invalid_media']],
  );
});

test('a database error while capturing rolls back completion and refunds the failed job', async (t) => {
  const { jobs, db } = fixture(t, { maxAttempts: 1 });
  jobs.grantCredits('alice', 10, 'registration');
  const job = jobs.create('alice', scene, 'capture-failure');
  db.exec(`
    CREATE TRIGGER simulated_ledger_fault BEFORE INSERT ON credit_ledger
    WHEN NEW.kind = 'capture' BEGIN SELECT RAISE(ABORT, 'ledger test fault'); END;
  `);
  await jobs.tick();
  assert.equal(jobs.get('alice', job.id).status, 'failed');
  assert.equal(jobs.get('alice', job.id).failureCode, 'settlement_failed');
  assert.equal(jobs.get('alice', job.id).resultAvailable, false);
  assert.deepEqual(balance(jobs), [10, 0]);
  assert.equal(jobs.wallet('alice').consumed, 0);
  assert.equal(jobs.wallet('alice').refunded, 5);
});

test('pending jobs and attempts survive restart; a stale attempt cannot charge or block its replacement', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gisrcorp-restart-'));
  const databasePath = join(directory, 'jobs.sqlite');
  const mediaDir = join(directory, 'media');
  const original = new DatabaseSync(databasePath);
  let timestamp = 1000;
  const options = { provider: fakeProvider, mediaDir, retryBaseMs: 0, jobTimeoutMs: 1000, now: () => timestamp };
  original.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('alice');");
  const beforeRestart = createJobs(original, options);
  beforeRestart.grantCredits('alice', 10, 'registration');
  const job = beforeRestart.create('alice', scene, 'survive-restart');
  const staleAttempt = 'unresponsive-attempt';
  original.prepare(
    "INSERT INTO generation_attempts (id, job_id, number, status, started_at) VALUES (?, ?, 1, 'running', 1000)",
  ).run(staleAttempt, job.id);
  original.prepare(`
    UPDATE generation_jobs SET status = 'processing', current_attempt_id = ?, attempt_count = 1, lease_until = 1010
    WHERE id = ?
  `).run(staleAttempt, job.id);
  const staleDirectory = join(mediaDir, `${job.id}-${staleAttempt}`);
  mkdirSync(staleDirectory);
  writeFileSync(join(staleDirectory, '.temporary'), 'private data');
  await beforeRestart.close();
  original.close();

  const restarted = new DatabaseSync(databasePath);
  const jobs = createJobs(restarted, options);
  t.after(async () => {
    await jobs.close();
    restarted.close();
    rmSync(directory, { recursive: true, force: true });
  });
  assert.deepEqual(balance(jobs), [5, 5]);
  assert.equal(await jobs.tick(), 0);
  assert.equal(jobs.get('alice', job.id).status, 'processing');
  timestamp = 1011;
  assert.equal(await jobs.tick(), 1);
  assert.equal(jobs.get('alice', job.id).status, 'completed');
  assert.equal(jobs.get('alice', job.id).attemptCount, 2);
  assert.deepEqual(balance(jobs), [5, 0]);
  timestamp += 61_000;
  await jobs.tick();
  assert.ok(!existsSync(staleDirectory));
  assert.ok(existsSync(jobs.media('alice', job.id)));
});

test('queue caps limit abusive load and a waiting customer gets the next available slot', async (t) => {
  let timestamp = 1000;
  const { jobs } = fixture(t, { maxActivePerUser: 2, maxActive: 3, now: () => timestamp });
  jobs.grantCredits('alice', 30, 'registration');
  jobs.grantCredits('bob', 30, 'registration');
  const alice1 = jobs.create('alice', scene, 'fairness-user-a-1');
  timestamp += 1;
  const alice2 = jobs.create('alice', scene, 'fairness-user-a-2');
  timestamp += 1;
  assert.throws(() => jobs.create('alice', scene, 'user-at-limit'), { code: 'USER_QUEUE_LIMIT' });
  const bob1 = jobs.create('bob', scene, 'fairness-user-b-1');
  assert.throws(() => jobs.create('bob', scene, 'queue-is-full'), { code: 'QUEUE_FULL' });
  await jobs.tick();
  assert.equal(jobs.get('alice', alice1.id).status, 'completed');
  timestamp += 1;
  await jobs.tick();
  assert.equal(jobs.get('bob', bob1.id).status, 'completed');
  assert.equal(jobs.get('alice', alice2.id).status, 'queued');
});

test('a live heartbeat keeps a running job reserved and a competing worker cannot duplicate it', async (t) => {
  let timestamp = 1000;
  const gate = Promise.withResolvers();
  const options = { leaseMs: 90, now: () => timestamp, provider: {
    async render(job, path) {
      await gate.promise;
      fakeProvider.render(job, path);
    },
  } };
  const { jobs, db, directory } = fixture(t, options);
  const competingWorker = createJobs(db, { ...options, mediaDir: directory, provider: fakeProvider });
  t.after(() => competingWorker.close());
  jobs.grantCredits('alice', 10, 'registration');
  const job = jobs.create('alice', scene, 'live-heartbeat');
  const processing = jobs.tick();
  try {
    assert.equal(jobs.get('alice', job.id).status, 'processing');
    assert.deepEqual(balance(jobs), [5, 5]);
    timestamp = 1030;
    await delay(55);

    timestamp = 1095;
    assert.equal(await competingWorker.tick(), 0);
    assert.equal(jobs.get('alice', job.id).attemptCount, 1);
    assert.deepEqual(balance(jobs), [5, 5]);
  } finally {
    gate.resolve();
    await processing;
  }
  assert.equal(jobs.get('alice', job.id).status, 'completed');
  assert.deepEqual(balance(jobs), [5, 0]);
});

test('moderation keeps unresolved or rejected descriptions out of the queue and preserves reports', async (t) => {
  const { jobs, db } = fixture(t);
  jobs.grantCredits('alice', 10, 'registration');
  const rejected = jobs.create('alice', { ...scene, prompt: 'Fixture textual de pornografía' }, 'policy-rejection');
  const reviewed = jobs.create('alice', { ...scene, prompt: 'Fixture de deepfake' }, 'policy-review');
  const abusive = jobs.create('alice', { ...scene, prompt: 'Fixture textual sobre extorsión' }, 'policy-abuse');
  assert.equal(rejected.status, 'rejected');
  assert.equal(abusive.status, 'rejected');
  assert.equal(reviewed.status, 'in_review');
  assert.deepEqual(balance(jobs), [10, 0]);
  assert.equal(await jobs.tick(), 0);
  const report = jobs.report('alice', reviewed.id, 'Solicito una revisión de prueba');
  assert.equal(report.status, 'open');
  assert.deepEqual(jobs.report('alice', reviewed.id, 'Otro texto de ejemplo'), report);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM job_moderation_decisions').get().total, 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM job_reports').get().total, 1);
});

test('an authorized review can only reject, and closing reports keeps an audit trail', async (t) => {
  const { jobs, db } = fixture(t);
  jobs.grantCredits('alice', 10, 'registration');
  const reviewed = jobs.create('alice', { ...scene, prompt: 'Fixture de deepfake' }, 'mod-demo-review');
  const report = jobs.report('alice', reviewed.id, 'Revisar el resultado de prueba');
  assert.throws(() => jobs.report('alice', reviewed.id, 'a'), { code: 'INVALID_REPORT' });
  assert.equal(jobs.listReview().pending[0].id, reviewed.id);
  assert.equal(jobs.listReview().reports[0].id, report.id);
  assert.ok(!Object.hasOwn(jobs.listReview().reports[0], 'userId'));
  assert.throws(() => jobs.resolveReview('bob', reviewed.id, { decision: 'approve', reason: 'Prueba' }), {
    code: 'INVALID_REVIEW_DECISION',
  });
  assert.throws(() => jobs.resolveReview('bob', reviewed.id, { decision: 'reject', reason: ' ' }), {
    code: 'INVALID_REPORT',
  });
  assert.equal(jobs.resolveReview('bob', reviewed.id, { decision: 'reject', reason: 'Ejemplo de auditoría' }).status, 'rejected');
  assert.throws(() => jobs.resolveReview('bob', reviewed.id, { decision: 'reject', reason: 'Ya revisado' }), {
    code: 'REVIEW_NOT_FOUND',
  });
  assert.equal(jobs.get('alice', reviewed.id).status, 'rejected');
  assert.deepEqual(balance(jobs), [10, 0]);
  assert.equal(await jobs.tick(), 0);
  assert.throws(() => jobs.closeReport('bob', 'unknown', { reason: 'Motivo válido' }), { code: 'REPORT_NOT_FOUND' });
  const closed = jobs.closeReport('bob', report.id, { reason: 'Se revisó la denuncia' });
  assert.equal(closed.status, 'resolved');
  assert.deepEqual(jobs.closeReport('bob', report.id, { reason: 'Repetición sin efecto' }), closed);
  assert.deepEqual(jobs.listReview(), { pending: [], reports: [] });
  assert.deepEqual(
    db.prepare('SELECT actor_id, action, reason FROM job_moderation_actions ORDER BY rowid').all().map(Object.values),
    [
      ['bob', 'review_rejected', 'Ejemplo de auditoría'],
      ['bob', 'report_closed', 'Se revisó la denuncia'],
    ],
  );
});

test('retention removes private output without changing historic consumption', async (t) => {
  let timestamp = 1000;
  const { jobs } = fixture(t, { retentionMs: 60, now: () => timestamp });
  jobs.grantCredits('alice', 10, 'registration');
  const job = jobs.create('alice', scene, 'media-retention');
  await jobs.tick();
  const path = jobs.media('alice', job.id);
  assert.ok(existsSync(path));
  timestamp += 60;
  assert.throws(() => jobs.media('alice', job.id), { code: 'JOB_NOT_FOUND' });
  assert.deepEqual(jobs.list('alice'), []);
  assert.ok(existsSync(path));
  await jobs.tick();
  assert.ok(!existsSync(path));
  assert.throws(() => jobs.media('alice', job.id), { code: 'JOB_NOT_FOUND' });
  assert.equal(jobs.wallet('alice').consumed, 5);
  assert.equal(jobs.stats().generatedSeconds, 5);
});
