CREATE TABLE billing_issuers (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('current','planned','demo','production_candidate')),
  opened_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE TABLE billing_issuer_versions (
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  version INTEGER NOT NULL CHECK (version > 0),
  profile_box TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (issuer_id,version)
);
CREATE TABLE billing_series (
  id TEXT PRIMARY KEY,
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  kind TEXT NOT NULL CHECK (kind IN ('receipt','invoice','credit_note','debit_note')),
  establishment TEXT NOT NULL,
  series TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('demo','production')),
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  UNIQUE(issuer_id,kind,establishment,environment,series)
);
CREATE UNIQUE INDEX billing_active_series ON billing_series(issuer_id,kind,environment) WHERE active=1;
CREATE TABLE billing_rules (
  id TEXT PRIMARY KEY,
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  effective_on TEXT NOT NULL,
  body TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  UNIQUE(issuer_id,effective_on)
);
CREATE TABLE billing_uit (
  exercise INTEGER PRIMARY KEY,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT NOT NULL,
  source TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE billing_buyer_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  profile_box TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX billing_buyer_owner ON billing_buyer_profiles(user_id,created_at);
CREATE TABLE billing_choices (
  order_id TEXT PRIMARY KEY REFERENCES payment_orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('receipt','invoice')),
  issuer_id TEXT NOT NULL,
  issuer_version INTEGER NOT NULL,
  series_id TEXT NOT NULL REFERENCES billing_series(id),
  buyer_box TEXT NOT NULL,
  FOREIGN KEY(issuer_id,issuer_version) REFERENCES billing_issuer_versions(issuer_id,version)
);
CREATE TABLE billing_documents (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL REFERENCES payment_orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  issuer_id TEXT NOT NULL,
  issuer_version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('receipt','invoice','credit_note','debit_note')),
  reference_id TEXT REFERENCES billing_documents(id),
  series_id TEXT NOT NULL REFERENCES billing_series(id),
  sequence_no BIGINT,
  rule_id TEXT REFERENCES billing_rules(id),
  state TEXT NOT NULL CHECK (state IN ('pending','requires_review','prepared','simulated_accepted','simulated_rejected','technical_error')),
  classification TEXT,
  base_minor BIGINT,
  tax_minor BIGINT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  snapshot_box TEXT NOT NULL,
  document_day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  issued_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at BIGINT NOT NULL,
  lease_until BIGINT,
  lease_id TEXT,
  result TEXT,
  UNIQUE(series_id,sequence_no),
  FOREIGN KEY(issuer_id,issuer_version) REFERENCES billing_issuer_versions(issuer_id,version)
);
CREATE INDEX billing_documents_owner ON billing_documents (user_id,created_at DESC,id);
CREATE INDEX billing_documents_period ON billing_documents (issuer_id,document_day,state,kind);
CREATE INDEX billing_documents_queue ON billing_documents (state,next_at,lease_until);
CREATE TABLE billing_artifacts (
  document_id TEXT PRIMARY KEY REFERENCES billing_documents(id),
  pdf_box TEXT NOT NULL,
  xml_box TEXT NOT NULL,
  pdf_hash TEXT NOT NULL,
  xml_hash TEXT NOT NULL
);
CREATE TABLE billing_events (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES billing_documents(id),
  state TEXT NOT NULL,
  code TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX billing_events_document ON billing_events(document_id,created_at);
CREATE TABLE billing_requests (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES billing_documents(id),
  source_key TEXT NOT NULL UNIQUE,
  detail_box TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending','reviewed')),
  amount_minor BIGINT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE TABLE billing_expenses (
  id TEXT PRIMARY KEY,
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  entry_id TEXT REFERENCES control_entries(id),
  evidence_id TEXT REFERENCES control_documents(entry_id),
  day TEXT NOT NULL,
  currency TEXT NOT NULL,
  category TEXT NOT NULL,
  basis TEXT NOT NULL,
  treatment TEXT NOT NULL,
  origin TEXT NOT NULL,
  scope TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  fiscal_credit_minor BIGINT NOT NULL CHECK (fiscal_credit_minor >= 0),
  note_box TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  UNIQUE(entry_id)
);
CREATE TABLE billing_tax_movements (
  id TEXT PRIMARY KEY,
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  reference TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  UNIQUE(issuer_id,kind,reference)
);
CREATE TABLE billing_obligations (
  id TEXT PRIMARY KEY,
  issuer_id TEXT NOT NULL REFERENCES billing_issuers(id),
  exercise INTEGER NOT NULL,
  ruc_digit TEXT,
  label TEXT NOT NULL,
  due_on TEXT,
  source TEXT,
  done_at TEXT,
  actor_id TEXT NOT NULL REFERENCES users(id)
);
