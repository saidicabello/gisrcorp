CREATE TABLE IF NOT EXISTS payment_checkout_sessions (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  adapter TEXT NOT NULL,
  method TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('created','pending','requires_authentication','authorized','captured','confirmed','rejected','cancelled','expired','requires_review')),
  reason TEXT,
  external_id TEXT UNIQUE,
  provider_state TEXT,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_checkout_state ON payment_checkout_sessions(adapter, method, state);
CREATE INDEX IF NOT EXISTS payment_orders_reporting ON payment_orders(currency, created_at, id);

CREATE TABLE IF NOT EXISTS payment_delivery_log (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  order_id TEXT REFERENCES payment_orders(id),
  adapter TEXT NOT NULL,
  channel TEXT NOT NULL,
  state TEXT NOT NULL,
  code TEXT,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_delivery_date ON payment_delivery_log(adapter, received_at DESC, id);
CREATE INDEX IF NOT EXISTS payment_delivery_order ON payment_delivery_log(order_id, received_at DESC);

CREATE TABLE IF NOT EXISTS payment_fee_rules (
  id TEXT PRIMARY KEY,
  adapter TEXT NOT NULL,
  method TEXT NOT NULL,
  currency TEXT NOT NULL,
  effective_on TEXT NOT NULL,
  rate_bps BIGINT NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  fixed_minor BIGINT NOT NULL CHECK (fixed_minor >= 0),
  tax_bps BIGINT NOT NULL CHECK (tax_bps BETWEEN 0 AND 10000),
  additional_minor BIGINT NOT NULL CHECK (additional_minor >= 0),
  actor_id TEXT NOT NULL REFERENCES users(id),
  UNIQUE(adapter, method, currency, effective_on)
);
CREATE TABLE IF NOT EXISTS payment_fee_quotes (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  rule_id TEXT NOT NULL REFERENCES payment_fee_rules(id),
  estimated_minor BIGINT NOT NULL CHECK (estimated_minor >= 0)
);
CREATE TABLE IF NOT EXISTS payment_settlements (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  settlement_ref TEXT NOT NULL UNIQUE,
  settled_on TEXT NOT NULL,
  fee_minor BIGINT NOT NULL CHECK (fee_minor >= 0),
  bank_minor BIGINT NOT NULL CHECK (bank_minor >= 0),
  fee_entry TEXT REFERENCES control_entries(id),
  bank_entry TEXT REFERENCES control_entries(id),
  actor_id TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS payment_adjustments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES payment_orders(id),
  kind TEXT NOT NULL CHECK (kind IN ('refund','dispute','chargeback')),
  state TEXT NOT NULL CHECK (state IN ('requested','approved','rejected','requires_review')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  credits_removed BIGINT NOT NULL DEFAULT 0 CHECK (credits_removed >= 0),
  requested_by TEXT NOT NULL REFERENCES users(id),
  reviewed_by TEXT REFERENCES users(id),
  evidence_id TEXT REFERENCES control_documents(entry_id),
  journal_id TEXT REFERENCES control_entries(id),
  reason TEXT NOT NULL,
  decision TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  UNIQUE(requested_by, id)
);
CREATE INDEX IF NOT EXISTS payment_adjustments_order ON payment_adjustments(order_id,state,kind);
