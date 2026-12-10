CREATE TABLE payment_vouchers (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(id),
  transaction_id TEXT NOT NULL UNIQUE REFERENCES payment_transactions(id),
  pdf BYTEA NOT NULL CHECK (length(pdf) BETWEEN 1 AND 65536)
);
