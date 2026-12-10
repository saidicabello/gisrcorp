-- Esquema inicial compatible con los servicios locales de GISRCORP.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','administrator')),
  verified_at BIGINT,
  mfa_secret TEXT,
  mfa_last_step BIGINT,
  created_at BIGINT NOT NULL
);
CREATE TABLE policy_acceptances (
  user_id TEXT NOT NULL REFERENCES users(id),
  version TEXT NOT NULL,
  accepted_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, version)
);
CREATE TABLE auth_tokens (
  digest TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
  expires_at BIGINT NOT NULL,
  UNIQUE (user_id, purpose)
);
CREATE TABLE user_sessions (
  digest TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at BIGINT NOT NULL
);
CREATE INDEX sessions_user ON user_sessions(user_id);
CREATE INDEX sessions_expiry ON user_sessions(expires_at);
CREATE TABLE auth_rate_windows (
  bucket TEXT PRIMARY KEY,
  hits BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX rate_expiry ON auth_rate_windows(expires_at);
CREATE TABLE privacy_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('access','delete','correct')),
  created_at BIGINT NOT NULL
);
CREATE INDEX privacy_user ON privacy_requests(user_id);
CREATE TABLE security_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  available BIGINT NOT NULL DEFAULT 0 CHECK (available >= 0),
  reserved BIGINT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  CHECK (available + reserved <= 9007199254740991)
);

CREATE TABLE generation_jobs (
  creation_sequence BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'mock' CHECK (length(provider_mode) BETWEEN 1 AND 40),
  prompt TEXT NOT NULL,
  aspect TEXT NOT NULL,
  seconds BIGINT NOT NULL CHECK (seconds > 0),
  width BIGINT NOT NULL CHECK (width > 0),
  height BIGINT NOT NULL CHECK (height > 0),
  fps BIGINT NOT NULL CHECK (fps > 0),
  seed BIGINT NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
  credits BIGINT NOT NULL CHECK (credits > 0),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  price_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'queued', 'processing', 'validating', 'completed', 'failed',
    'cancelled', 'rejected', 'in_review'
  )),
  progress BIGINT NOT NULL CHECK (progress BETWEEN 0 AND 100),
  attempt_count BIGINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  current_attempt_id TEXT,
  lease_until BIGINT,
  available_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  failure_code TEXT,
  result_attempt_id TEXT,
  deleted_at BIGINT,
  UNIQUE (user_id, idempotency_key),
  CHECK (
    (status IN ('processing', 'validating') AND current_attempt_id IS NOT NULL AND lease_until IS NOT NULL)
    OR
    (status NOT IN ('processing', 'validating') AND current_attempt_id IS NULL AND lease_until IS NULL)
  ),
  CHECK ((status = 'completed') = (result_attempt_id IS NOT NULL))
);

CREATE INDEX generation_queue
  ON generation_jobs(provider_mode, status, available_at, created_at, creation_sequence);
CREATE INDEX generation_leases
  ON generation_jobs(status, lease_until);
CREATE INDEX generation_owner
  ON generation_jobs(user_id, created_at DESC, creation_sequence DESC);
CREATE INDEX generation_owner_status
  ON generation_jobs(user_id, status);

CREATE TABLE generation_attempts (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES generation_jobs(id),
  number BIGINT NOT NULL CHECK (number > 0),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'abandoned')),
  started_at BIGINT NOT NULL,
  finished_at BIGINT,
  failure_code TEXT,
  purge_after BIGINT,
  purged_at BIGINT,
  storage_mode TEXT NOT NULL DEFAULT 'local' CHECK (storage_mode IN ('local', 's3')),
  media_sha256 TEXT CHECK (media_sha256 ~ '^[a-f0-9]{64}$'),
  delivered_at BIGINT,
  delivery_next_at BIGINT,
  delivery_attempts BIGINT NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  UNIQUE (job_id, number),
  UNIQUE (job_id, id),
  CHECK ((status = 'running') = (finished_at IS NULL))
);

ALTER TABLE generation_jobs
  ADD CONSTRAINT generation_job_current_attempt
    FOREIGN KEY (id, current_attempt_id) REFERENCES generation_attempts(job_id, id),
  ADD CONSTRAINT generation_job_result_attempt
    FOREIGN KEY (id, result_attempt_id) REFERENCES generation_attempts(job_id, id);

CREATE INDEX generation_attempt_purge
  ON generation_attempts(purge_after) WHERE purged_at IS NULL;
CREATE INDEX generation_delivery_queue
  ON generation_attempts(delivery_next_at) WHERE delivered_at IS NULL;

CREATE TABLE credit_ledger (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  job_id TEXT REFERENCES generation_jobs(id),
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  available_delta BIGINT NOT NULL,
  reserved_delta BIGINT NOT NULL,
  available_after BIGINT NOT NULL CHECK (available_after >= 0),
  reserved_after BIGINT NOT NULL CHECK (reserved_after >= 0),
  created_at BIGINT NOT NULL,
  UNIQUE (user_id, reference),
  CHECK (available_delta != 0 OR reserved_delta != 0)
);

CREATE INDEX credit_ledger_owner ON credit_ledger(user_id, id DESC);
CREATE UNIQUE INDEX credit_ledger_single_reservation
  ON credit_ledger(job_id) WHERE kind = 'reserve';
CREATE UNIQUE INDEX credit_ledger_single_settlement
  ON credit_ledger(job_id) WHERE kind IN ('capture', 'refund');

CREATE TABLE job_moderation_decisions (
  job_id TEXT PRIMARY KEY REFERENCES generation_jobs(id),
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'reject', 'review')),
  reason TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE job_reports (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES generation_jobs(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at BIGINT NOT NULL,
  UNIQUE (job_id, user_id)
);

CREATE TABLE job_moderation_actions (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  job_id TEXT NOT NULL REFERENCES generation_jobs(id),
  report_id TEXT REFERENCES job_reports(id),
  action TEXT NOT NULL CHECK (action IN ('review_rejected', 'report_closed')),
  reason TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  CHECK ((action = 'report_closed') = (report_id IS NOT NULL))
);

CREATE TABLE payment_package_prices (
  package_id TEXT NOT NULL,
  version BIGINT NOT NULL CHECK (version > 0),
  credits BIGINT NOT NULL CHECK (credits > 0),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency = 'PEN'),
  created_at TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (package_id, version)
);
CREATE TABLE payment_orders (
  creation_sequence BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  package_id TEXT NOT NULL,
  package_version BIGINT NOT NULL,
  credits BIGINT NOT NULL CHECK (credits > 0),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency = 'PEN'),
  provider TEXT NOT NULL CHECK (provider = 'demo'),
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (package_id, package_version) REFERENCES payment_package_prices(package_id, version),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX payment_orders_user_date ON payment_orders(user_id, created_at DESC, creation_sequence DESC);
CREATE TABLE payment_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(id),
  provider TEXT NOT NULL CHECK (provider = 'demo'),
  status TEXT NOT NULL CHECK (status IN ('approved', 'rejected')),
  recorded_at TEXT NOT NULL
);
CREATE TABLE payment_webhook_events (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES payment_transactions(id),
  order_id TEXT NOT NULL REFERENCES payment_orders(id),
  body_hash TEXT NOT NULL,
  received_at TEXT NOT NULL
);
