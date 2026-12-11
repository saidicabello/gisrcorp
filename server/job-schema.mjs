import { appTransaction } from './database.mjs';

export async function createJobSchema(db) {
  if (db.dialect !== 'sqlite') return;
  await appTransaction(db, async () => {
    await db.exec(`
    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id),
      available INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
      reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
      CHECK (available + reserved <= 9007199254740991)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS generation_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'mock',
      prompt TEXT NOT NULL,
      aspect TEXT NOT NULL,
      seconds INTEGER NOT NULL CHECK (seconds > 0),
      width INTEGER NOT NULL CHECK (width > 0),
      height INTEGER NOT NULL CHECK (height > 0),
      fps INTEGER NOT NULL CHECK (fps > 0),
      seed INTEGER NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
      credits INTEGER NOT NULL CHECK (credits > 0),
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      currency TEXT NOT NULL,
      price_version TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN (
        'queued', 'processing', 'validating', 'completed', 'failed',
        'cancelled', 'rejected', 'in_review'
      )),
      progress INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100),
      attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
      current_attempt_id TEXT REFERENCES generation_attempts(id),
      lease_until INTEGER,
      available_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      failure_code TEXT,
      result_attempt_id TEXT REFERENCES generation_attempts(id),
      deleted_at INTEGER,
      UNIQUE (user_id, idempotency_key),
      CHECK (
        (status IN ('processing', 'validating') AND current_attempt_id IS NOT NULL AND lease_until IS NOT NULL)
        OR
        (status NOT IN ('processing', 'validating') AND current_attempt_id IS NULL AND lease_until IS NULL)
      ),
      CHECK ((status = 'completed') = (result_attempt_id IS NOT NULL))
    ) STRICT;

    CREATE INDEX IF NOT EXISTS generation_queue
      ON generation_jobs(status, available_at, created_at, id);
    CREATE INDEX IF NOT EXISTS generation_leases
      ON generation_jobs(status, lease_until);
    CREATE INDEX IF NOT EXISTS generation_owner
      ON generation_jobs(user_id, created_at DESC, id);
    CREATE INDEX IF NOT EXISTS generation_owner_status
      ON generation_jobs(user_id, status);

    CREATE TABLE IF NOT EXISTS generation_attempts (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES generation_jobs(id),
      number INTEGER NOT NULL CHECK (number > 0),
      status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'abandoned')),
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      failure_code TEXT,
      purge_after INTEGER,
      purged_at INTEGER,
      storage_mode TEXT NOT NULL DEFAULT 'local',
      media_sha256 TEXT,
      delivered_at INTEGER,
      delivery_next_at INTEGER,
      delivery_attempts INTEGER NOT NULL DEFAULT 0,
      UNIQUE (job_id, number),
      CHECK ((status = 'running') = (finished_at IS NULL))
    ) STRICT;

    CREATE INDEX IF NOT EXISTS generation_attempt_purge
      ON generation_attempts(purge_after) WHERE purged_at IS NULL;

    CREATE TABLE IF NOT EXISTS credit_ledger (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      job_id TEXT REFERENCES generation_jobs(id),
      kind TEXT NOT NULL,
      reference TEXT NOT NULL,
      available_delta INTEGER NOT NULL,
      reserved_delta INTEGER NOT NULL,
      available_after INTEGER NOT NULL CHECK (available_after >= 0),
      reserved_after INTEGER NOT NULL CHECK (reserved_after >= 0),
      created_at INTEGER NOT NULL,
      UNIQUE (user_id, reference),
      CHECK (available_delta != 0 OR reserved_delta != 0)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS credit_ledger_owner ON credit_ledger(user_id, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_single_reservation
      ON credit_ledger(job_id) WHERE kind = 'reserve';
    CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_single_settlement
      ON credit_ledger(job_id) WHERE kind IN ('capture', 'refund');

    CREATE TABLE IF NOT EXISTS job_moderation_decisions (
      job_id TEXT PRIMARY KEY REFERENCES generation_jobs(id),
      decision TEXT NOT NULL CHECK (decision IN ('allow', 'reject', 'review')),
      reason TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS job_reports (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES generation_jobs(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at INTEGER NOT NULL,
      UNIQUE (job_id, user_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS job_moderation_actions (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      job_id TEXT NOT NULL REFERENCES generation_jobs(id),
      report_id TEXT REFERENCES job_reports(id),
      action TEXT NOT NULL CHECK (action IN ('review_rejected', 'report_closed')),
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK ((action = 'report_closed') = (report_id IS NOT NULL))
    ) STRICT;
    `);
    // Keep existing SQLite installations usable after introducing real providers and private object storage.
    const jobColumns = new Set((await db.prepare('PRAGMA table_info(generation_jobs)').all()).map(({ name }) => name));
    if (!jobColumns.has('provider_mode')) {
      await db.exec("ALTER TABLE generation_jobs ADD COLUMN provider_mode TEXT NOT NULL DEFAULT 'mock'");
    }
    const attemptColumns = new Set((await db.prepare('PRAGMA table_info(generation_attempts)').all()).map(({ name }) => name));
    const attemptUpgrades = {
      storage_mode: "TEXT NOT NULL DEFAULT 'local'",
      media_sha256: 'TEXT',
      media_bytes: 'INTEGER CHECK (media_bytes > 0 AND media_bytes <= 52428800)',
      delivered_at: 'INTEGER',
      delivery_next_at: 'INTEGER',
      delivery_attempts: 'INTEGER NOT NULL DEFAULT 0',
    };
    for (const [name, definition] of Object.entries(attemptUpgrades)) {
      if (!attemptColumns.has(name)) await db.exec(`ALTER TABLE generation_attempts ADD COLUMN ${name} ${definition}`);
    }
    await db.exec(`
      CREATE INDEX IF NOT EXISTS generation_provider_queue ON generation_jobs(provider_mode, status, available_at, created_at);
      CREATE INDEX IF NOT EXISTS generation_delivery_queue ON generation_attempts(delivery_next_at) WHERE delivered_at IS NULL;
    `);
  });
}
