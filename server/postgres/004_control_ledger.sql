CREATE TABLE control_accounts (
  code TEXT PRIMARY KEY, label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('asset','liability','income','expense','equity'))
);
CREATE TABLE control_entries (
  id TEXT PRIMARY KEY, event_key TEXT NOT NULL UNIQUE,
  occurred_at TEXT NOT NULL, recorded_at TEXT NOT NULL, actor_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('demo','manual','import','estimate')),
  currency TEXT NOT NULL CHECK (currency IN ('PEN','USD')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 100000000000),
  debit TEXT NOT NULL REFERENCES control_accounts(code),
  credit TEXT NOT NULL REFERENCES control_accounts(code),
  reference TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
  supplier TEXT NOT NULL, method TEXT NOT NULL,
  fx_micros BIGINT, fx_date TEXT, fx_origin TEXT,
  reversal_of TEXT UNIQUE REFERENCES control_entries(id),
  CHECK (debit <> credit),
  CHECK ((fx_micros IS NULL AND fx_date IS NULL AND fx_origin IS NULL)
    OR (currency = 'USD' AND fx_micros > 0 AND fx_date IS NOT NULL AND fx_origin IS NOT NULL))
);
CREATE INDEX control_entries_period ON control_entries(currency, occurred_at, id);
CREATE INDEX control_entries_reference ON control_entries(kind, reference);
