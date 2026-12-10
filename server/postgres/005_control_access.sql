CREATE TABLE control_members (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','accountant','technical','support','moderator'))
);
CREATE UNIQUE INDEX control_single_owner ON control_members(role) WHERE role = 'owner';
CREATE TABLE control_audit (
  id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL,
  resource TEXT NOT NULL, outcome TEXT NOT NULL, occurred_at TEXT NOT NULL
);
CREATE INDEX control_audit_date ON control_audit(occurred_at);
CREATE TABLE control_recovery (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id)
);
