import { createHash, randomInt, randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { appTransaction } from './database.mjs';
import { problem as jobError } from './errors.mjs';
import { createJobSchema } from './job-schema.mjs';
import { commercialVersion } from './commercial-catalog.mjs';
import { allocationDigest, createCommercialWallet, dayMs } from './commercial-wallet.mjs';
import { parseVideoRequest, quoteVideo, screenPrompt, videoConfig } from './job-policy.mjs';
import { createJobWorker } from './job-worker.mjs';
import { createJobModeration } from './job-moderation.mjs';

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const ACTIVE_STATUSES = "'queued', 'processing', 'validating'";
const MAX_TIMER_MS = (2 ** 31) - 1;
const defaultVideoPolicy = { quote: quoteVideo, config: videoConfig, parse: parseVideoRequest };

function publicJob(row) {
  return {
    id: row.id,
    prompt: row.prompt,
    aspect: row.aspect,
    seconds: row.seconds,
    width: row.width,
    height: row.height,
    fps: row.fps,
    seed: row.seed,
    credits: row.credits,
    amountMinor: row.amount_minor,
    currency: row.currency,
    priceVersion: row.price_version,
    status: row.status,
    progress: row.progress,
    attemptCount: row.attempt_count,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    failureCode: row.failure_code,
    providerMode: row.provider_mode,
    ...(row.price_version === commercialVersion ? { creditType: row.credit_type, sourceJobId: row.source_job_id } : {}),
    resultAvailable: row.status === 'completed' && row.deleted_at === null,
  };
}

export async function createJobs(db, {
  provider,
  mediaDir,
  mediaStorage,
  onRefund = () => {},
  onCompleted = () => {},
  videoPolicy = defaultVideoPolicy,
  commercialEnabled = false,
  leaseMs = 15_000,
  jobTimeoutMs = 120_000,
  retryBaseMs = 1_000,
  maxAttempts = 3,
  maxActivePerUser = 3,
  maxActive = 100,
  workerConcurrency = 1,
  retentionMs = 30 * 24 * 60 * 60 * 1_000,
  now = Date.now,
} = {}) {
  if (typeof provider?.render !== 'function' || typeof mediaDir !== 'string' || !mediaDir) {
    throw new TypeError('La cola requiere un procesador de video y un directorio multimedia privado.');
  }
  const limits = [leaseMs, jobTimeoutMs, maxAttempts, maxActivePerUser, maxActive, workerConcurrency, retentionMs];
  if (limits.some((value) => !Number.isSafeInteger(value) || value < 1)
    || leaseMs > MAX_TIMER_MS || jobTimeoutMs > MAX_TIMER_MS
    || !Number.isSafeInteger(retryBaseMs) || retryBaseMs < 0) {
    throw new TypeError('Los límites de la cola deben ser enteros válidos.');
  }
  const providerMode = videoPolicy.config().providerMode;
  if (typeof providerMode !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(providerMode)) {
    throw new TypeError('El tipo del procesador de video no es válido.');
  }

  const privateDir = resolve(mediaDir);
  mkdirSync(privateDir, { recursive: true, mode: 0o700 });
  await createJobSchema(db);
  const commercial = await createCommercialWallet(db, { enabled: commercialEnabled, now });

  const transact = (callback) => appTransaction(db, callback);

  function mediaExpired(row) {
    return row.status === 'completed' && row.updated_at + (row.retention_ms ?? retentionMs) <= now();
  }

  const findOwned = db.prepare('SELECT * FROM generation_jobs WHERE id = ? AND user_id = ?');
  async function owned(userId, id, includeDeleted = false) {
    const row = await findOwned.get(id, userId);
    if (!row || (!includeDeleted && (row.deleted_at !== null || mediaExpired(row)))) {
      throw jobError(404, 'JOB_NOT_FOUND', 'No se encontró la generación.');
    }
    return row;
  }

  const openWallet = db.prepare('INSERT INTO wallets (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING');
  const changeBalance = db.prepare(`
    UPDATE wallets
    SET available = available + ?, reserved = reserved + ?
    WHERE user_id = ? AND available + ? >= 0 AND reserved + ? >= 0
      AND available + reserved + ? <= 9007199254740991
    RETURNING available, reserved
  `);
  const findLedgerEntry = db.prepare('SELECT * FROM credit_ledger WHERE user_id = ? AND reference = ?');
  const insertLedgerEntry = db.prepare(`
    INSERT INTO credit_ledger (
      user_id, job_id, kind, reference, available_delta, reserved_delta, available_after, reserved_after, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  async function recordBalance(userId, { kind, reference, jobId = null, availableDelta, reservedDelta }) {
    const existing = await findLedgerEntry.get(userId, reference);
    if (existing) {
      if (existing.job_id !== jobId || existing.kind !== kind
        || existing.available_delta !== availableDelta || existing.reserved_delta !== reservedDelta) {
        throw jobError(409, 'CREDIT_REFERENCE_CONFLICT', 'La referencia de créditos ya se usó para otra operación.');
      }
      return { available: existing.available_after, reserved: existing.reserved_after };
    }
    await openWallet.run(userId);
    const balance = await changeBalance.get(
      availableDelta, reservedDelta, userId, availableDelta, reservedDelta, availableDelta + reservedDelta,
    );
    if (!balance) {
      if (kind === 'reserve') {
        throw jobError(409, 'INSUFFICIENT_CREDITS', 'No hay créditos disponibles suficientes para este video.');
      }
      if (kind === 'capture' || kind === 'refund') {
        throw new Error('No existe una reserva suficiente para liquidar el trabajo.');
      }
      throw jobError(409, 'CREDIT_LIMIT', 'La operación supera el límite de créditos de la cuenta.');
    }
    await insertLedgerEntry.run(
      userId, jobId, kind, reference, availableDelta, reservedDelta, balance.available, balance.reserved, now(),
    );
    return { available: balance.available, reserved: balance.reserved };
  }

  async function settle(job, kind) {
    await recordBalance(job.user_id, {
      kind,
      jobId: job.id,
      reference: `job:${job.id}:${kind}`,
      availableDelta: kind === 'refund' ? job.credits : 0,
      reservedDelta: -job.credits,
    });
    if (commercial) await commercial.settle(job, kind);
    if (kind === 'refund') await onRefund(job.user_id, job.id, job.credits);
  }

  async function grantCreditsInTransaction(userId, credits, reference, {
    kind = 'promotion', creditType = 'standard', orderId, membershipPlan, termsVersion,
  } = {}) {
    if (!db.isTransaction) throw new Error('La acreditación requiere una transacción abierta.');
    if (!Number.isSafeInteger(credits) || credits < 1
      || typeof reference !== 'string' || !/^[A-Za-z0-9._:-]{1,160}$/.test(reference)
      || reference.startsWith('job:') || typeof kind !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(kind)
      || ['reserve', 'capture', 'refund'].includes(kind)) {
      throw jobError(400, 'INVALID_CREDIT_GRANT', 'La acreditación de créditos no es válida.');
    }
    const existing = await findLedgerEntry.get(userId, reference);
    const balance = await recordBalance(userId, { kind, reference, availableDelta: credits, reservedDelta: 0 });
    if (commercial && !existing) {
      if (membershipPlan) await commercial.activate(userId, orderId, membershipPlan);
      else await commercial.grant(userId, reference, credits, {
        creditType, orderId, version: termsVersion, source: kind === 'purchase' ? 'purchase' : 'promotion',
      });
    }
    return balance;
  }

  async function reversePurchaseInTransaction(userId,credits,adjustmentId,orderId) {
    if (!db.isTransaction) throw new Error('La devolución requiere una transacción abierta.');
    if (!Number.isSafeInteger(credits) || credits < 1) throw jobError(400,'INVALID_CREDIT_GRANT','Créditos inválidos.');
    const reference = `payment-adjustment:${adjustmentId}`;
    if (commercial && !await findLedgerEntry.get(userId, reference) && !await commercial.reverse(userId, orderId, credits)) {
      throw jobError(409, 'CREDIT_LIMIT', 'La compra requiere revisión antes de devolver sus créditos.');
    }
    return recordBalance(userId,{kind:'purchase_reversal',reference,availableDelta:-credits,reservedDelta:0});
  }

  function grantCredits(userId, credits, reference, options) {
    return transact(() => grantCreditsInTransaction(userId, credits, reference, options));
  }

  const readWallet = db.prepare(`
    WITH totals AS (
      SELECT
        COALESCE(SUM(CASE WHEN kind IN ('purchase', 'sandbox_purchase') THEN available_delta END), 0) AS purchased,
        COALESCE(SUM(CASE WHEN kind = 'promotion' THEN available_delta END), 0) AS promotional,
        COALESCE(-SUM(CASE WHEN kind = 'capture' THEN reserved_delta END), 0) AS consumed,
        COALESCE(SUM(CASE WHEN kind = 'refund' THEN available_delta END), 0) AS refunded
      FROM credit_ledger WHERE user_id = ?1
    ), recent AS (
      SELECT id, job_id, kind, reference, available_delta, reserved_delta, available_after, reserved_after, created_at
      FROM credit_ledger WHERE user_id = ?1 ORDER BY id DESC LIMIT 100
    )
    SELECT COALESCE(wallets.available, 0) AS available, COALESCE(wallets.reserved, 0) AS reserved,
      totals.*, recent.*
    FROM totals LEFT JOIN wallets ON wallets.user_id = ?1 LEFT JOIN recent ON 1 = 1
    ORDER BY recent.id DESC
  `);

  async function wallet(userId) {
    const rows = await readWallet.all(userId);
    const { available, reserved, purchased, promotional, consumed, refunded } = rows[0];
    const details = commercial && await commercial.details(userId);
    return {
      available: details ? details.types.standard.available + details.types.priority.available : available,
      reserved, purchased, promotional, consumed, refunded,
      ...(details ? { commercial: details } : {}),
      ledger: rows.filter((row) => row.id !== null).map((row) => ({
        id: row.id,
        jobId: row.job_id,
        kind: row.kind,
        reference: row.reference,
        availableDelta: row.available_delta,
        reservedDelta: row.reserved_delta,
        availableAfter: row.available_after,
        reservedAfter: row.reserved_after,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  }

  const findExisting = db.prepare('SELECT * FROM generation_jobs WHERE user_id = ? AND idempotency_key = ?');
  const countUserJobs = db.prepare(`
    SELECT COUNT(*) AS total FROM generation_jobs WHERE user_id = ? AND status IN (${ACTIVE_STATUSES})
  `);
  const countActiveJobs = db.prepare(`SELECT COUNT(*) AS total FROM generation_jobs WHERE status IN (${ACTIVE_STATUSES})`);
  const insertJob = db.prepare(`
    INSERT INTO generation_jobs (
      id, user_id, idempotency_key, request_hash, provider_mode, prompt, aspect, seconds, width, height, fps, seed, credits,
      amount_minor, currency, price_version, status, progress, available_at, created_at, updated_at, failure_code,
      credit_type, source_job_id, retention_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDecision = db.prepare(`
    INSERT INTO job_moderation_decisions (job_id, decision, reason, policy_version, created_at) VALUES (?, ?, ?, ?, ?)
  `);

  async function create(userId, input, idempotencyKey) {
    if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw jobError(400, 'INVALID_IDEMPOTENCY_KEY', 'Envía una clave de idempotencia válida para crear el video.');
    }
    return transact(async () => {
      const existing = await findExisting.get(userId, idempotencyKey);
      const request = existing && commercial && existing.price_version !== commercialVersion
        ? parseVideoRequest(input) : videoPolicy.parse(input);
      const { prompt, aspect, seconds, seed, creditType, allowFuture, allowPurchased, futureDay, sourceJobId } = request;
      const requestHash = createHash('sha256').update(JSON.stringify({
        prompt, aspect, seconds, seed, creditType, allowFuture, allowPurchased, futureDay, sourceJobId,
      })).digest('hex');
      if (existing) {
        if (existing.request_hash !== requestHash || existing.provider_mode !== providerMode) {
          throw jobError(409, 'IDEMPOTENCY_CONFLICT', 'La clave de idempotencia pertenece a otra solicitud.');
        }
        if (existing.deleted_at !== null || mediaExpired(existing)) {
          throw jobError(410, 'JOB_REMOVED', 'El resultado de esta solicitud ya se eliminó.');
        }
        return publicJob(existing);
      }
      const membership = commercial && await commercial.active(userId);
      const terms = membership && JSON.parse(membership.terms_json);
      const extension = sourceJobId ? await extensionDetails(userId, request) : null;

      const decision = screenPrompt(request.prompt);
      if (decision.decision === 'allow') {
        if ((await countUserJobs.get(userId)).total >= (terms?.pendingLimit ?? (commercial ? 1 : maxActivePerUser))) {
          throw jobError(429, 'USER_QUEUE_LIMIT', 'Espera a que termine una de tus generaciones activas.');
        }
        if ((await countActiveJobs.get()).total >= maxActive) {
          throw jobError(503, 'QUEUE_FULL', 'La cola está llena. Inténtalo en unos minutos.');
        }
      }
      const id = randomUUID();
      const timestamp = now();
      const status = { allow: 'queued', reject: 'rejected', review: 'in_review' }[decision.decision];
      const failureCode = { allow: null, reject: 'policy_rejected', review: 'policy_review' }[decision.decision];
      await insertJob.run(
        id, userId, idempotencyKey, requestHash, providerMode, request.prompt, request.aspect, extension?.totalSeconds ?? request.seconds,
        request.width, request.height, request.fps, request.seed ?? randomInt(2 ** 32),
        request.credits, request.amountMinor, request.currency, request.priceVersion, status,
        timestamp, timestamp, timestamp, failureCode, creditType ?? 'standard', sourceJobId ?? null,
        terms ? terms.retentionDays * dayMs : null,
      );
      await insertDecision.run(id, decision.decision, decision.reason, decision.policyVersion, timestamp);
      if (status === 'queued') {
        if (commercial) await commercial.reserve(userId, id, request);
        await recordBalance(userId, {
          kind: 'reserve', reference: `job:${id}:reserve`, jobId: id,
          availableDelta: -request.credits, reservedDelta: request.credits,
        });
      }
      return publicJob(await owned(userId, id));
    });
  }

  const fetchJobs = db.prepare(`
    SELECT * FROM generation_jobs WHERE user_id = ? AND deleted_at IS NULL
      AND (status <> 'completed' OR updated_at + COALESCE(retention_ms, ?) > ?)
    ORDER BY created_at DESC, ${db.dialect === 'postgres' ? 'creation_sequence' : 'rowid'} DESC LIMIT 100
  `);
  const updateCancelled = db.prepare(`
    UPDATE generation_jobs SET status = 'cancelled', updated_at = ?, failure_code = NULL
    WHERE id = ? AND status = 'queued'
  `);

  function cancel(userId, id) {
    return transact(async () => {
      const job = await owned(userId, id);
      if (job.status === 'cancelled') return publicJob(job);
      if (job.status !== 'queued') {
        throw jobError(409, 'JOB_NOT_CANCELLABLE', 'Solo se pueden cancelar las generaciones que están en cola.');
      }
      await updateCancelled.run(now(), id);
      await settle(job, 'refund');
      return publicJob(await owned(userId, id));
    });
  }

  const markDeleted = db.prepare('UPDATE generation_jobs SET deleted_at = ? WHERE id = ?');
  const schedulePurge = db.prepare('UPDATE generation_attempts SET purge_after = ? WHERE id = ?');

  const worker = createJobWorker(db, {
    provider, providerMode, mediaStorage, privateDir, transaction: transact, settle, onCompleted, publicJob, leaseMs, jobTimeoutMs, retryBaseMs,
    maxAttempts, workerConcurrency, retentionMs, now, extend: renderExtension,
  });

  async function remove(userId, id) {
    const attemptId = await transact(async () => {
      const job = await owned(userId, id, true);
      if (job.status !== 'completed') {
        throw jobError(409, 'JOB_NOT_REMOVABLE', 'Solo se pueden eliminar los resultados de generaciones completadas.');
      }
      if (job.deleted_at === null) {
        const dependent = await db.prepare(`SELECT id FROM generation_jobs WHERE source_job_id=? AND status IN (${ACTIVE_STATUSES}) LIMIT 1`).get(id);
        if (dependent) throw jobError(409,'EXTENSION_ACTIVE','Espera a que termine la extensión antes de eliminar su video original.');
        const timestamp = now();
        await markDeleted.run(timestamp, job.id);
        await schedulePurge.run(timestamp, job.result_attempt_id);
      }
      return job.result_attempt_id;
    });
    await worker.purgeResult(attemptId);
    return { id, deleted: true };
  }

  const findStorage = db.prepare('SELECT storage_mode,media_sha256,media_bytes FROM generation_attempts WHERE id = ?');
  async function extensionDetails(userId, request) {
    if (!userId || typeof provider.extend !== 'function') throw jobError(409,'EXTENSION_UNAVAILABLE','La extensión requiere sesión y un proveedor compatible.');
    const source = await owned(userId, request.sourceJobId);
    const totalSeconds = source.seconds + request.seconds;
    if (source.status !== 'completed' || source.aspect !== request.aspect || totalSeconds > videoPolicy.config().extensionMaximumSeconds) {
      throw jobError(409,'EXTENSION_UNAVAILABLE','Elige un video disponible de la misma proporción y una duración total admitida.');
    }
    const storage = await findStorage.get(source.result_attempt_id);
    if (storage?.storage_mode === 's3' && (!mediaStorage?.read || !storage.media_sha256 || !storage.media_bytes)) {
      throw jobError(409,'EXTENSION_UNAVAILABLE','El video no tiene una copia verificable para la extensión.');
    }
    await media(userId, source.id);
    return { sourceSeconds: source.seconds, additionalSeconds: request.seconds, totalSeconds };
  }

  async function renderExtension(job, path, signal) {
    const source = await owned(job.user_id, job.source_job_id, true);
    if (source.deleted_at !== null || source.status !== 'completed') throw new Error('No está disponible el video original.');
    const stored = await findStorage.get(source.result_attempt_id);
    let sourcePath = worker.attemptPath(source.id, source.result_attempt_id);
    if (stored?.storage_mode === 's3') {
      sourcePath = resolve(path, '..', 'source.mp4');
      await mediaStorage.read({ jobId: source.id, attemptId: source.result_attempt_id, path: sourcePath,
        sha256: stored.media_sha256, bytes: stored.media_bytes, signal });
    }
    await provider.extend(publicJob(job), path, { signal, sourcePath, sourceSeconds: source.seconds });
  }

  async function commercialQuote(userId, input) {
    const quote = videoPolicy.quote(input);
    if (!commercial) return quote;
    const request = videoPolicy.parse({ ...input, prompt: 'Cotización' });
    const extension = quote.sourceJobId && await extensionDetails(userId, quote);
    if (extension) Object.assign(quote, extension);
    if (userId) {
      try {
        quote.allocation = await commercial.allocation(userId, request);
        quote.allocationDigest = allocationDigest(quote.allocation);
        quote.allocation = quote.allocation.map(({reference,...item})=>item);
      }
      catch (error) {
        if (error.code !== 'INSUFFICIENT_CREDITS') throw error;
        quote.allocation = null;
      }
    }
    return quote;
  }
  async function media(userId, id) {
    const job = await owned(userId, id);
    if (job.status !== 'completed') {
      throw jobError(409, 'RESULT_NOT_AVAILABLE', 'El resultado todavía no está disponible.');
    }
    const stored = await findStorage.get(job.result_attempt_id);
    if (stored?.storage_mode === 's3') {
      if (!mediaStorage) throw jobError(503, 'STORAGE_UNAVAILABLE', 'El almacenamiento privado no está disponible.');
      return { jobId: job.id, attemptId: job.result_attempt_id };
    }
    const path = worker.attemptPath(job.id, job.result_attempt_id);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
      throw jobError(404, 'RESULT_NOT_FOUND', 'No se encontró el archivo del resultado.');
    }
    return path;
  }

  const moderation = createJobModeration(db, { transact, owned, now });

  const countStatuses = db.prepare('SELECT status, COUNT(*) AS total FROM generation_jobs GROUP BY status');
  const sumBalances = db.prepare(`
    SELECT COALESCE(SUM(available), 0) AS "availableCredits", COALESCE(SUM(reserved), 0) AS "reservedCredits" FROM wallets
  `);
  const activeBalances = commercial && db.prepare(`SELECT COALESCE(SUM(available),0) AS available
    FROM commercial_credit_lots WHERE starts_at<=?1 AND (expires_at IS NULL OR expires_at>?1)`);
  const sumProcessing = db.prepare(`
    SELECT COALESCE(SUM(j.seconds), 0) AS "generatedSeconds",
      COALESCE(AVG(a.finished_at - a.started_at), 0) / 1000.0 AS "meanProcessingSeconds"
    FROM generation_jobs j JOIN generation_attempts a ON a.id = j.result_attempt_id
  `);

  async function stats() {
    const [statuses, totals, processing] = await Promise.all([countStatuses.all(), sumBalances.get(), sumProcessing.get()]);
    if (commercial) totals.availableCredits = (await activeBalances.get(now())).available;
    const statusCounts = Object.fromEntries(statuses.map(({ status, total }) => [status, total]));
    return {
      statusCounts, queued: statusCounts.queued ?? 0,
      processing: (statusCounts.processing ?? 0) + (statusCounts.validating ?? 0),
      completed: statusCounts.completed ?? 0, failed: statusCounts.failed ?? 0, cancelled: statusCounts.cancelled ?? 0,
      ...totals, ...processing,
    };
  }

  return {
    config: videoPolicy.config, quote: videoPolicy.quote, commercialQuote, commercial, create,
    list: async (userId) => (await fetchJobs.all(userId, retentionMs, now())).map(publicJob),
    get: async (userId, id) => ({ ...publicJob(await owned(userId, id)), ...(commercial ? {
      creditAllocations: (await commercial.readAllocations.all(id)).map(({source, day_number, credits, status})=>({source,day:day_number,credits,status})),
    } : {}) }),
    cancel, remove, media, ...moderation, wallet, grantCredits, grantCreditsInTransaction, reversePurchaseInTransaction,
    tick: worker.tick, close: worker.close, stats,
  };
}
