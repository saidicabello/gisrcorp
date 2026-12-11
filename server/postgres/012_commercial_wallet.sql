CREATE TABLE IF NOT EXISTS commercial_mode (
  version TEXT PRIMARY KEY CHECK (version = 'demo-commercial-1'),
  activated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS commercial_payment_terms (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  terms_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commercial_memberships (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  plan_id TEXT NOT NULL,
  terms_json TEXT NOT NULL,
  starts_at BIGINT NOT NULL,
  ends_at BIGINT NOT NULL CHECK (ends_at > starts_at),
  ended_at BIGINT CHECK (ended_at >= starts_at AND ended_at <= ends_at)
);
CREATE INDEX IF NOT EXISTS commercial_memberships_owner ON commercial_memberships(user_id, starts_at);

CREATE TABLE IF NOT EXISTS commercial_credit_lots (
  user_id TEXT NOT NULL REFERENCES users(id),
  reference TEXT NOT NULL,
  credit_type TEXT NOT NULL CHECK (credit_type IN ('standard','priority')),
  source TEXT NOT NULL CHECK (source IN ('legacy','purchase','promotion','membership','retry')),
  acquired_at BIGINT NOT NULL,
  starts_at BIGINT NOT NULL,
  expires_at BIGINT CHECK (expires_at > starts_at),
  order_id TEXT REFERENCES payment_orders(id),
  membership_id TEXT REFERENCES commercial_memberships(order_id),
  day_number INTEGER CHECK (day_number BETWEEN 1 AND 30),
  terms_version TEXT,
  original BIGINT NOT NULL CHECK (original > 0),
  available BIGINT NOT NULL CHECK (available >= 0),
  reserved BIGINT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  consumed BIGINT NOT NULL DEFAULT 0 CHECK (consumed >= 0),
  reversed BIGINT NOT NULL DEFAULT 0 CHECK (reversed >= 0),
  PRIMARY KEY (user_id, reference),
  UNIQUE (membership_id, day_number, credit_type),
  CHECK (available + reserved + consumed + reversed = original),
  CHECK ((source = 'membership') = (membership_id IS NOT NULL AND day_number IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS commercial_credit_lots_allocation ON commercial_credit_lots(user_id, credit_type, starts_at, expires_at);

CREATE TABLE IF NOT EXISTS commercial_credit_allocations (
  job_id TEXT NOT NULL REFERENCES generation_jobs(id),
  user_id TEXT NOT NULL,
  lot_reference TEXT NOT NULL,
  credits BIGINT NOT NULL CHECK (credits > 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','capture','refund')),
  PRIMARY KEY (job_id, lot_reference),
  FOREIGN KEY (user_id, lot_reference) REFERENCES commercial_credit_lots(user_id, reference)
);

CREATE TABLE IF NOT EXISTS commercial_queue_state (
  provider_mode TEXT PRIMARY KEY,
  priority_streak INTEGER NOT NULL CHECK (priority_streak >= 0)
);

CREATE TABLE IF NOT EXISTS commercial_cost_versions (
  id TEXT PRIMARY KEY,
  created_at BIGINT NOT NULL,
  sequence BIGINT NOT NULL UNIQUE CHECK (sequence > 0),
  actor_id TEXT NOT NULL REFERENCES users(id),
  inputs TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS control_staff_access (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  state TEXT NOT NULL CHECK (state IN ('operator','revoked'))
);

ALTER TABLE generation_jobs ADD COLUMN credit_type TEXT NOT NULL DEFAULT 'standard' CHECK (credit_type IN ('standard','priority'));
ALTER TABLE generation_jobs ADD COLUMN source_job_id TEXT REFERENCES generation_jobs(id);
ALTER TABLE generation_jobs ADD COLUMN retention_ms BIGINT CHECK (retention_ms > 0);
CREATE INDEX IF NOT EXISTS generation_commercial_queue ON generation_jobs(provider_mode, status, credit_type, available_at);
