CREATE TABLE control_tax_calendar (
  id TEXT PRIMARY KEY,
  due_on TEXT NOT NULL,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  UNIQUE(due_on,title)
);
CREATE INDEX control_tax_dates ON control_tax_calendar(due_on,id);
CREATE INDEX control_clients_joined ON users(role,created_at,id);
CREATE INDEX control_credit_owner_date ON credit_ledger(user_id,created_at,id);
CREATE INDEX control_voucher_transaction_date ON payment_transactions(recorded_at,id);
CREATE INDEX control_entry_reconciliation ON control_entries(currency,reference);
