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
  provider, providerMode, mediaStorage, privateDir, transaction, settle, onCompleted, publicJob, leaseMs, jobTimeoutMs, retryBaseMs,
  maxAttempts, workerConcurrency, retentionMs, now, extend,
}) {
  const controllers = new Set();
  const storageMode = mediaStorage ? 's3' : 'local';
  let inFlight;
  let closing = false;
  let lastCleanupAt = -Infinity;

  function attemptPath(jobId, attemptId) {
    return join(privateDir, `${jobId}-${attemptId}`, 'video.mp4');
  }

  const countProcessing = db.prepare(`
    SELECT COUNT(*) AS total FROM generation_jobs WHERE provider_mode = ? AND status IN ('processing', 'validating')
  `);
  const nextJob = db.prepare(`
    SELECT j.*
    FROM generation_jobs j
    WHERE j.provider_mode = ? AND j.status = 'queued' AND j.available_at <= ?
    ORDER BY CASE WHEN j.created_at <= ? THEN 0
                  WHEN j.credit_type = ? THEN 1 ELSE 2 END, COALESCE((
      SELECT MAX(a.started_at)
      FROM generation_jobs previous JOIN generation_attempts a ON a.job_id = previous.id
      WHERE previous.user_id = j.user_id
    ), -1), j.created_at, j.${db.dialect === 'postgres' ? 'creation_sequence' : 'rowid'}
    LIMIT 1
  `);
  const queueState = db.prepare('SELECT priority_streak FROM commercial_queue_state WHERE provider_mode=?');
  const updateQueue = db.prepare(`INSERT INTO commercial_queue_state(provider_mode,priority_streak) VALUES (?,?)
    ON CONFLICT(provider_mode) DO UPDATE SET priority_streak=excluded.priority_streak`);
  const priorityQuota = 3;
  const insertAttempt = db.prepare(`
    INSERT INTO generation_attempts (id, job_id, number, status, started_at, storage_mode)
    VALUES (?, ?, ?, 'running', ?, ?)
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
    WHERE provider_mode = ? AND status IN ('processing', 'validating') AND lease_until <= ?
    ${db.dialect === 'postgres' ? 'FOR UPDATE' : ''}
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

  async function failAttempt(job, failureCode, aborted, timestamp) {
    const attemptId = job.current_attempt_id;
    const retry = job.attempt_count < maxAttempts;
    const availableAt = timestamp + Math.min(30_000, retryBaseMs * (2 ** Math.min(job.attempt_count - 1, 16)));
    const outcome = retry
      ? await retryJob.run(timestamp, availableAt, failureCode, job.id, attemptId)
      : await failJob.run(timestamp, failureCode, job.id, attemptId);
    if (!outcome.changes) return false;
    const purgeAfter = aborted || mediaStorage ? timestamp + jobTimeoutMs : timestamp;
    await finishAttemptRecord.run(aborted ? 'abandoned' : 'failed', timestamp, failureCode, purgeAfter, attemptId);
    if (!retry) await settle(job, 'refund');
    return true;
  }

  function claim() {
    return transaction(async () => {
      const timestamp = now();
      for (const expired of await findExpired.all(providerMode, timestamp)) {
        await failAttempt(expired, 'lease_expired', true, timestamp);
      }
      const spareSlots = Math.max(0, workerConcurrency - (await countProcessing.get(providerMode)).total);
      const jobs = [];
      let streak = spareSlots ? (await queueState.get(providerMode))?.priority_streak ?? 0 : 0;
      for (let slot = 0; slot < spareSlots; slot += 1) {
        const job = await nextJob.get(providerMode, timestamp, timestamp - 15 * MINUTE_MS,
          streak >= priorityQuota ? 'standard' : 'priority');
        if (!job) break;
        const newStreak = job.credit_type === 'priority' ? Math.min(streak + 1, priorityQuota) : 0;
        if (newStreak !== streak) await updateQueue.run(providerMode, newStreak);
        streak = newStreak;
        const attemptId = randomUUID();
        await insertAttempt.run(attemptId, job.id, job.attempt_count + 1, timestamp, storageMode);
        jobs.push(await lockJob.get(attemptId, timestamp + leaseMs, timestamp, job.id));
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

  const recordUpload = db.prepare('UPDATE generation_attempts SET media_sha256 = ?, media_bytes = ?, delivery_next_at = ? WHERE id = ?');

  function complete(job, attemptId, uploaded) {
    return transaction(async () => {
      const timestamp = now();
      if (!(await finishJob.run(attemptId, timestamp, job.id, attemptId, timestamp)).changes) return false;
      await finishAttemptRecord.run('completed', timestamp, null, null, attemptId);
      if (uploaded) {
        const retryAt = typeof provider.confirmDelivery === 'function' ? timestamp : null;
        await recordUpload.run(uploaded.sha256,uploaded.bytes??null,retryAt,attemptId);
      }
      await settle(job, 'capture');
      await onCompleted(job.user_id, job.id);
      return true;
    });
  }

  const markPurged = db.prepare('UPDATE generation_attempts SET purged_at = ? WHERE id = ?');
  const postponePurge = db.prepare(`
    UPDATE generation_attempts SET purge_after = ?
    WHERE id = ? AND purged_at IS NULL AND purge_after <= ?
  `);

  function removeScratch(jobId, attemptId) {
    try {
      rmSync(dirname(attemptPath(jobId, attemptId)), { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }

  async function purgeAttempt(jobId, attemptId, mode) {
    if (mode === 's3' && !mediaStorage) return;
    try {
      if (!removeScratch(jobId, attemptId)) throw new Error('No se pudo eliminar el archivo temporal.');
      if (mode === 's3') {
        await mediaStorage.delete({ jobId, attemptId, signal: AbortSignal.timeout(10_000) });
      }
    } catch {
      const timestamp = now();
      await postponePurge.run(timestamp + MINUTE_MS, attemptId, timestamp);
      return;
    }
    await markPurged.run(now(), attemptId);
  }

  const expireResults = db.prepare(`
    UPDATE generation_jobs SET deleted_at = ?
    WHERE status = 'completed' AND updated_at + COALESCE(retention_ms, ?2) <= ?1 AND deleted_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM generation_jobs child WHERE child.source_job_id=generation_jobs.id
        AND child.status IN ('queued','processing','validating'))
    RETURNING result_attempt_id
  `);
  const schedulePurge = db.prepare('UPDATE generation_attempts SET purge_after = ? WHERE id = ?');
  const findPurges = db.prepare(`
    SELECT id, job_id, storage_mode FROM generation_attempts
    WHERE purge_after <= ? AND purged_at IS NULL AND storage_mode IN ('local', ?)
    ORDER BY purge_after LIMIT 4
  `);
  const findPurge = db.prepare(`
    SELECT id, job_id, storage_mode FROM generation_attempts
    WHERE id = ? AND purge_after <= ? AND purged_at IS NULL
  `);

  const purgeSelected = (attempt) => purgeAttempt(attempt.job_id, attempt.id, attempt.storage_mode);

  async function purgeResult(attemptId) {
    const attempt = await findPurge.get(attemptId, now());
    if (attempt) await purgeSelected(attempt);
  }

  async function purge() {
    const timestamp = now();
    await transaction(async () => {
      for (const result of await expireResults.all(timestamp, retentionMs)) {
        await schedulePurge.run(timestamp, result.result_attempt_id);
      }
    });
    const attempts = await findPurges.all(timestamp, storageMode);
    await Promise.all(attempts.map(purgeSelected));
    lastCleanupAt = timestamp;
  }

  const nextDelivery = db.prepare(`
    SELECT j.*, a.id AS delivery_attempt_id, a.media_sha256, a.delivery_attempts
    FROM generation_attempts a JOIN generation_jobs j ON j.result_attempt_id = a.id
    WHERE j.provider_mode = ? AND a.delivered_at IS NULL AND a.delivery_next_at <= ?
    ORDER BY a.delivery_next_at LIMIT 1
  `);
  const markDelivered = db.prepare('UPDATE generation_attempts SET delivered_at = ?, delivery_next_at = NULL WHERE id = ?');
  const retryDelivery = db.prepare(`
    UPDATE generation_attempts SET delivery_next_at = ?, delivery_attempts = delivery_attempts + 1
    WHERE id = ? AND delivered_at IS NULL
  `);

  async function deliver() {
    if (typeof provider.confirmDelivery !== 'function') return;
    const job = await nextDelivery.get(providerMode, now());
    if (!job) return;
    try {
      await provider.confirmDelivery(publicJob(job), { sha256: job.media_sha256 }, { signal: AbortSignal.timeout(5_000) });
    } catch {
      const delayMs = 1000 * (2 ** Math.min(job.delivery_attempts, 10));
      await retryDelivery.run(now() + delayMs, job.delivery_attempt_id);
      return;
    }
    await markDelivered.run(now(), job.delivery_attempt_id);
  }

  async function render(job) {
    const attemptId = job.current_attempt_id;
    const path = attemptPath(job.id, attemptId);
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(jobTimeoutMs);
    const signal = AbortSignal.any([controller.signal, deadline]);
    controllers.add(controller);
    let accepted = false;
    let failureCommitted = false;
    let failureCode = 'provider_failed';
    let heartbeatError;
    let renewing = false;
    const heartbeat = setInterval(async () => {
      if (renewing) return;
      renewing = true;
      try {
        const timestamp = now();
        if (!(await renewLease.run(timestamp + leaseMs, job.id, attemptId, timestamp)).changes) controller.abort();
      } catch (error) {
        heartbeatError = error;
        controller.abort();
      } finally {
        renewing = false;
      }
    }, Math.max(1, Math.floor(leaseMs / 3)));
    heartbeat.unref();

    try {
      mkdirSync(dirname(path), { mode: 0o700 });
      if (job.source_job_id) await extend(job, path, signal);
      else await provider.render(publicJob(job), path, { signal });
      signal.throwIfAborted();
      const timestamp = now();
      if (!(await markValidating.run(timestamp, job.id, attemptId, timestamp)).changes) return;
      failureCode = 'invalid_media';
      validateMedia(path);
      failureCode = 'storage_failed';
      let uploaded;
      if (mediaStorage) {
        uploaded=await mediaStorage.publish({ jobId:job.id,attemptId,path,signal });
        if (typeof uploaded?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(uploaded.sha256)) throw new Error('El almacenamiento no confirmó la huella.');
        signal.throwIfAborted();
      }
      failureCode = 'settlement_failed';
      accepted = await complete(job, attemptId, uploaded);
    } catch {
      if (heartbeatError) failureCode = 'heartbeat_failed';
      else if (deadline.aborted) failureCode = 'processing_timeout';
      else if (closing) failureCode = 'worker_shutdown';
      failureCommitted = await transaction(async () => {
        const current = await findCurrentAttempt.get(job.id, attemptId);
        return current ? failAttempt(current, failureCode, false, now()) : false;
      });
    } finally {
      clearInterval(heartbeat);
      controllers.delete(controller);
      if (mediaStorage) removeScratch(job.id, attemptId);
      if (!accepted && failureCommitted && !mediaStorage) await purgeAttempt(job.id, attemptId, storageMode);
    }
  }

  async function runTick() {
    if (now() - lastCleanupAt >= Math.min(MINUTE_MS, retentionMs)) await purge();
    await deliver();
    const jobs = await claim();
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

  return { attemptPath, tick, close, purgeResult };
}
