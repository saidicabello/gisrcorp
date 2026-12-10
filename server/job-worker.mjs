import { randomUUID } from 'node:crypto';
import { constants, closeSync, fstatSync, mkdirSync, openSync, readSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MINUTE_MS = 60_000;

function validateMedia(path) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const metadata = fstatSync(file);
    const header = Buffer.alloc(12);
    if (!metadata.isFile() || metadata.size > MAX_VIDEO_BYTES
      || readSync(file, header, 0, header.length, 0) !== header.length
      || header.readUInt32BE(0) < 12 || header.readUInt32BE(0) > metadata.size
      || header.toString('ascii', 4, 8) !== 'ftyp') {
      throw new Error('El procesador no entregó un MP4 válido.');
    }
  } finally {
    closeSync(file);
  }
}

export function createJobWorker(db, {
  provider, privateDir, transaction, settle, publicJob, leaseMs, jobTimeoutMs, retryBaseMs,
  maxAttempts, workerConcurrency, retentionMs, now,
}) {
  const controllers = new Set();
  let inFlight;
  let closing = false;
  let lastCleanupAt = -Infinity;

  function attemptPath(jobId, attemptId) {
    return join(privateDir, `${jobId}-${attemptId}`, 'video.mp4');
  }

  const countProcessing = db.prepare(`
    SELECT COUNT(*) AS total FROM generation_jobs WHERE status IN ('processing', 'validating')
  `);
  const nextJob = db.prepare(`
    SELECT j.*
    FROM generation_jobs j
    WHERE j.status = 'queued' AND j.available_at <= ?
    ORDER BY COALESCE((
      SELECT MAX(a.started_at)
      FROM generation_jobs previous JOIN generation_attempts a ON a.job_id = previous.id
      WHERE previous.user_id = j.user_id
    ), -1), j.created_at, j.rowid
    LIMIT 1
  `);
  const insertAttempt = db.prepare(`
    INSERT INTO generation_attempts (id, job_id, number, status, started_at) VALUES (?, ?, ?, 'running', ?)
  `);
  const lockJob = db.prepare(`
    UPDATE generation_jobs
    SET status = 'processing', progress = 20, attempt_count = attempt_count + 1, current_attempt_id = ?,
        lease_until = ?, failure_code = NULL, updated_at = ?
    WHERE id = ? AND status = 'queued'
    RETURNING *
  `);
  const findExpired = db.prepare(`
    SELECT * FROM generation_jobs
    WHERE status IN ('processing', 'validating') AND lease_until <= ?
  `);
  const finishAttemptRecord = db.prepare(`
    UPDATE generation_attempts
    SET status = ?, finished_at = ?, failure_code = ?, purge_after = ?
    WHERE id = ? AND status = 'running'
  `);
  const retryJob = db.prepare(`
    UPDATE generation_jobs
    SET status = 'queued', progress = 0, updated_at = ?, available_at = ?, failure_code = ?,
        current_attempt_id = NULL, lease_until = NULL
    WHERE id = ? AND current_attempt_id = ?
  `);
  const failJob = db.prepare(`
    UPDATE generation_jobs
    SET status = 'failed', progress = 0, updated_at = ?, failure_code = ?, current_attempt_id = NULL, lease_until = NULL
    WHERE id = ? AND current_attempt_id = ?
  `);

  function failAttempt(job, failureCode, aborted, timestamp) {
    const attemptId = job.current_attempt_id;
    const retry = job.attempt_count < maxAttempts;
    const availableAt = timestamp + Math.min(30_000, retryBaseMs * (2 ** Math.min(job.attempt_count - 1, 16)));
    const outcome = retry
      ? retryJob.run(timestamp, availableAt, failureCode, job.id, attemptId)
      : failJob.run(timestamp, failureCode, job.id, attemptId);
    if (!outcome.changes) return;
    const purgeAfter = aborted ? timestamp + jobTimeoutMs : timestamp;
    finishAttemptRecord.run(aborted ? 'abandoned' : 'failed', timestamp, failureCode, purgeAfter, attemptId);
    if (!retry) settle(job, 'refund');
  }

  function claim() {
    return transaction(() => {
      const timestamp = now();
      for (const expired of findExpired.all(timestamp)) {
        failAttempt(expired, 'lease_expired', true, timestamp);
      }
      const spareSlots = Math.max(0, workerConcurrency - countProcessing.get().total);
      const jobs = [];
      for (let slot = 0; slot < spareSlots; slot += 1) {
        const job = nextJob.get(timestamp);
        if (!job) break;
        const attemptId = randomUUID();
        insertAttempt.run(attemptId, job.id, job.attempt_count + 1, timestamp);
        jobs.push(lockJob.get(attemptId, timestamp + leaseMs, timestamp, job.id));
      }
      return jobs;
    });
  }

  const renewLease = db.prepare(`
    UPDATE generation_jobs SET lease_until = ?
    WHERE id = ? AND current_attempt_id = ? AND lease_until > ?
  `);
  const markValidating = db.prepare(`
    UPDATE generation_jobs SET status = 'validating', progress = 90, updated_at = ?
    WHERE id = ? AND status = 'processing' AND current_attempt_id = ? AND lease_until > ?
  `);
  const finishJob = db.prepare(`
    UPDATE generation_jobs
    SET status = 'completed', progress = 100, result_attempt_id = ?, updated_at = ?, failure_code = NULL,
        current_attempt_id = NULL, lease_until = NULL
    WHERE id = ? AND current_attempt_id = ? AND status = 'validating' AND lease_until > ?
  `);
  const findCurrentAttempt = db.prepare(`
    SELECT * FROM generation_jobs WHERE id = ? AND current_attempt_id = ?
  `);

  function complete(job, attemptId) {
    return transaction(() => {
      const timestamp = now();
      if (!finishJob.run(attemptId, timestamp, job.id, attemptId, timestamp).changes) return false;
      finishAttemptRecord.run('completed', timestamp, null, null, attemptId);
      settle(job, 'capture');
      return true;
    });
  }

  const markPurged = db.prepare('UPDATE generation_attempts SET purged_at = ? WHERE id = ?');

  function purgeAttempt(jobId, attemptId) {
    try {
      rmSync(dirname(attemptPath(jobId, attemptId)), { recursive: true, force: true });
    } catch {
      return;
    }
    markPurged.run(now(), attemptId);
  }

  const expireResults = db.prepare(`
    UPDATE generation_jobs SET deleted_at = ?
    WHERE status = 'completed' AND updated_at <= ? AND deleted_at IS NULL
    RETURNING result_attempt_id
  `);
  const schedulePurge = db.prepare('UPDATE generation_attempts SET purge_after = ? WHERE id = ?');
  const findPurges = db.prepare(`
    SELECT id, job_id FROM generation_attempts
    WHERE purge_after <= ? AND purged_at IS NULL ORDER BY purge_after LIMIT 100
  `);

  function purge() {
    const timestamp = now();
    transaction(() => {
      for (const result of expireResults.all(timestamp, timestamp - retentionMs)) {
        schedulePurge.run(timestamp, result.result_attempt_id);
      }
    });
    for (const attempt of findPurges.all(timestamp)) purgeAttempt(attempt.job_id, attempt.id);
    lastCleanupAt = timestamp;
  }

  async function render(job) {
    const attemptId = job.current_attempt_id;
    const path = attemptPath(job.id, attemptId);
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(jobTimeoutMs);
    const signal = AbortSignal.any([controller.signal, deadline]);
    controllers.add(controller);
    let accepted = false;
    let failureCode = 'provider_failed';
    let heartbeatError;
    const heartbeat = setInterval(() => {
      try {
        const timestamp = now();
        if (!renewLease.run(timestamp + leaseMs, job.id, attemptId, timestamp).changes) controller.abort();
      } catch (error) {
        heartbeatError = error;
        controller.abort();
      }
    }, Math.max(1, Math.floor(leaseMs / 3)));
    heartbeat.unref();

    try {
      mkdirSync(dirname(path), { mode: 0o700 });
      await provider.render(publicJob(job), path, { signal });
      signal.throwIfAborted();
      const timestamp = now();
      if (!markValidating.run(timestamp, job.id, attemptId, timestamp).changes) return;
      failureCode = 'invalid_media';
      validateMedia(path);
      failureCode = 'settlement_failed';
      accepted = complete(job, attemptId);
    } catch {
      if (heartbeatError) failureCode = 'heartbeat_failed';
      else if (deadline.aborted) failureCode = 'processing_timeout';
      else if (closing) failureCode = 'worker_shutdown';
      transaction(() => {
        const current = findCurrentAttempt.get(job.id, attemptId);
        if (current) failAttempt(current, failureCode, false, now());
      });
    } finally {
      clearInterval(heartbeat);
      controllers.delete(controller);
      if (!accepted) purgeAttempt(job.id, attemptId);
    }
  }

  async function runTick() {
    if (now() - lastCleanupAt >= Math.min(MINUTE_MS, retentionMs)) purge();
    const jobs = claim();
    const results = await Promise.allSettled(jobs.map(render));
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) throw new AggregateError(failed.map((result) => result.reason), 'No se pudo actualizar la cola.');
    return jobs.length;
  }

  function tick() {
    if (closing) return Promise.resolve(0);
    if (!inFlight) {
      inFlight = runTick().finally(() => { inFlight = undefined; });
    }
    return inFlight;
  }

  async function close() {
    closing = true;
    for (const controller of controllers) controller.abort();
    await inFlight;
  }

  return { attemptPath, tick, close, purge };
}
