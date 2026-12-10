CREATE TABLE transactional_mail (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  recipient TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verification', 'password_reset', 'recharge', 'refund', 'generation')),
  transport TEXT NOT NULL CHECK (transport IN ('mock', 'resend')),
  context TEXT NOT NULL,
  token_box TEXT,
  expires_at BIGINT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'simulated', 'accepted', 'failed', 'expired', 'suppressed')),
  created_at BIGINT NOT NULL,
  next_at BIGINT NOT NULL,
  first_attempt_at BIGINT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_id TEXT,
  lease_until BIGINT,
  sent_at BIGINT,
  provider_id TEXT,
  last_error TEXT
);
CREATE INDEX transactional_mail_dispatch ON transactional_mail(transport, status, next_at);
CREATE INDEX transactional_mail_owner ON transactional_mail(user_id, created_at DESC, id DESC);
CREATE INDEX transactional_mail_token_expiry ON transactional_mail(expires_at) WHERE token_box IS NOT NULL;
