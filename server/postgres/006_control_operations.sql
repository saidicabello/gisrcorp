CREATE TABLE control_documents (
  entry_id TEXT PRIMARY KEY REFERENCES control_entries(id), filename TEXT NOT NULL,
  pdf BYTEA NOT NULL CHECK (length(pdf) BETWEEN 5 AND 2097152)
);
CREATE TABLE control_imports (
  digest TEXT PRIMARY KEY, currency TEXT NOT NULL CHECK (currency IN ('PEN','USD')),
  created_at TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE control_bank_rows (
  id TEXT PRIMARY KEY, import_digest TEXT NOT NULL REFERENCES control_imports(digest),
  movement_date TEXT NOT NULL, reference TEXT NOT NULL, amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
  currency TEXT NOT NULL CHECK (currency IN ('PEN','USD')), UNIQUE(currency,reference)
);
CREATE TABLE control_tax_rules (
  effective_on TEXT PRIMARY KEY, rate_bps INTEGER NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  basis TEXT NOT NULL CHECK (basis IN ('advance','recognition')), classification TEXT NOT NULL,
  inclusive INTEGER NOT NULL CHECK (inclusive IN (0,1)), reason TEXT NOT NULL
);
CREATE TABLE control_tax_adjustments (
  reference TEXT PRIMARY KEY, day TEXT NOT NULL, currency TEXT NOT NULL CHECK (currency IN ('PEN','USD')),
  adjustment_minor BIGINT NOT NULL CHECK (adjustment_minor <> 0), reason TEXT NOT NULL,
  document_entry TEXT REFERENCES control_documents(entry_id)
);
CREATE TABLE control_costs (
  job_id TEXT PRIMARY KEY REFERENCES generation_jobs(id), gpu TEXT NOT NULL, model TEXT NOT NULL,
  workflow TEXT NOT NULL, basis TEXT NOT NULL CHECK (basis IN ('estimated','measured','invoiced')),
  currency TEXT NOT NULL CHECK (currency IN ('PEN','USD')),
  hourly_minor BIGINT NOT NULL, preparation_ms BIGINT NOT NULL, inference_ms BIGINT NOT NULL,
  transfer_ms BIGINT NOT NULL, idle_ms BIGINT NOT NULL, storage_minor BIGINT NOT NULL,
  fee_minor BIGINT NOT NULL, allocated_minor BIGINT NOT NULL, paid_minor BIGINT
);
