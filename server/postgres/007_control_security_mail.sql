ALTER TABLE transactional_mail DROP CONSTRAINT transactional_mail_kind_check;
ALTER TABLE transactional_mail ADD CONSTRAINT transactional_mail_kind_check
  CHECK (kind IN ('verification','password_reset','recharge','refund','generation','security_alert'));
CREATE INDEX control_audit_failed_access ON control_audit(actor_id, action, outcome, occurred_at);
