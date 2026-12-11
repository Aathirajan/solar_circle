-- ============================================================================
-- 00_rollback.sql — MANUAL-ONLY rollback for 00_dashboard_views.sql.
--
-- SCOPE WARNING (read before running): this file is intended ONLY for a
-- disposable fresh database built from repo SQL, where 00_dashboard_views.sql
-- created these objects. The shared preview (and production) ALREADY contain
-- app_leads, pincode_stats, its unique index, and refresh_pincode_stats()
-- from before this migration was versioned — running this rollback there
-- would DESTROY live objects that pre-date the migration. Never run this
-- against preview or production. Never run it automatically.
--
-- Drops exactly the inventoried objects in reverse dependency order:
-- refresh function (depends on the matview) first, then the supporting
-- unique index (CONCURRENTLY prerequisite), then the materialized view,
-- then the plain view. Base corpus tables are untouched; no data migration
-- is involved (views/matviews are derived), but the matview's computed rows
-- disappear with it and return only on re-apply + refresh.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.refresh_pincode_stats() FROM service_role;
DROP FUNCTION IF EXISTS public.refresh_pincode_stats();

DROP INDEX IF EXISTS public.pincode_stats_pk;

DROP MATERIALIZED VIEW IF EXISTS public.pincode_stats;

DROP VIEW IF EXISTS public.app_leads;
