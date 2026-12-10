-- ============================================================================
-- 00b_rollback.sql — MANUAL-ONLY rollback for 00b_tenant_tables.sql.
-- Disposable isolated project ONLY. Never shared preview or production.
-- Drops the four tenant tables in an order with no dependents first
-- (there are no inter-tenant FKs by design). IRREVERSIBLE: all rows in
-- these tables are lost. Intended use is tearing down a disposable
-- database only — never run where real data exists.
-- ============================================================================

DROP TABLE IF EXISTS public.reservation_requests;
DROP TABLE IF EXISTS public.subscriptions;
DROP TABLE IF EXISTS public.members;
DROP TABLE IF EXISTS public.organizations;
