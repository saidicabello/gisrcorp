DO $gisrcorp_roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gisrcorp_app') THEN
    CREATE ROLE gisrcorp_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname='gisrcorp_app' AND
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR NOT rolcanlogin)
  ) THEN
    RAISE EXCEPTION 'El rol gisrcorp_app existe con atributos incompatibles.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='gisrcorp_app'))
    OR has_schema_privilege('gisrcorp_app','gisrcorp','CREATE') THEN
    RAISE EXCEPTION 'Revisa las membresías o permisos DDL de gisrcorp_app antes de continuar.';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO gisrcorp_app',current_database());
END
$gisrcorp_roles$;

GRANT USAGE ON SCHEMA gisrcorp TO gisrcorp_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA gisrcorp TO gisrcorp_app;
GRANT SELECT ON ALL TABLES IN SCHEMA gisrcorp TO gisrcorp_app;

GRANT INSERT, UPDATE, DELETE ON gisrcorp.auth_tokens,gisrcorp.user_sessions,gisrcorp.auth_rate_windows,
  gisrcorp.control_members TO gisrcorp_app;
GRANT INSERT, DELETE ON gisrcorp.control_recovery TO gisrcorp_app;
GRANT INSERT, UPDATE ON gisrcorp.users,gisrcorp.wallets,gisrcorp.generation_jobs,gisrcorp.generation_attempts,
  gisrcorp.job_reports,gisrcorp.payment_orders,gisrcorp.transactional_mail,gisrcorp.payment_checkout_sessions,
  gisrcorp.payment_adjustments,gisrcorp.billing_issuers,gisrcorp.billing_series,gisrcorp.billing_documents,
  gisrcorp.billing_requests,gisrcorp.billing_obligations TO gisrcorp_app;
GRANT INSERT ON gisrcorp.policy_acceptances,gisrcorp.privacy_requests,gisrcorp.security_audit,gisrcorp.credit_ledger,
  gisrcorp.job_moderation_decisions,gisrcorp.job_moderation_actions,gisrcorp.payment_package_prices,
  gisrcorp.payment_transactions,gisrcorp.payment_webhook_events,gisrcorp.payment_vouchers,
  gisrcorp.payment_delivery_log,gisrcorp.payment_fee_rules,gisrcorp.payment_fee_quotes,gisrcorp.payment_settlements,
  gisrcorp.control_accounts,gisrcorp.control_entries,gisrcorp.control_audit,gisrcorp.control_documents,
  gisrcorp.control_imports,gisrcorp.control_bank_rows,gisrcorp.control_tax_rules,gisrcorp.control_tax_adjustments,
  gisrcorp.control_costs,gisrcorp.control_tax_calendar,gisrcorp.billing_issuer_versions,gisrcorp.billing_rules,
  gisrcorp.billing_uit,gisrcorp.billing_buyer_profiles,gisrcorp.billing_choices,gisrcorp.billing_artifacts,
  gisrcorp.billing_events,gisrcorp.billing_expenses,gisrcorp.billing_tax_movements TO gisrcorp_app;

-- Permisos operativos de la migración 012, cuando esté instalada.
DO $gisrcorp_commercial$
BEGIN
  IF to_regclass('gisrcorp.commercial_credit_lots') IS NOT NULL THEN
    GRANT INSERT ON gisrcorp.commercial_mode, gisrcorp.commercial_payment_terms, gisrcorp.commercial_cost_versions TO gisrcorp_app;
    GRANT INSERT, UPDATE ON gisrcorp.commercial_memberships, gisrcorp.commercial_credit_lots,
      gisrcorp.commercial_credit_allocations, gisrcorp.commercial_queue_state, gisrcorp.control_staff_access TO gisrcorp_app;
  END IF;
END
$gisrcorp_commercial$;

DO $gisrcorp_offers$
BEGIN
  IF to_regclass('gisrcorp.commercial_offer_versions') IS NOT NULL THEN
    GRANT INSERT ON gisrcorp.commercial_offer_versions TO gisrcorp_app;
  END IF;
END
$gisrcorp_offers$;
