-- ============================================================================
-- 09c_rollback.sql — MANUAL-ONLY rollback for 09c_crm_activities_archived.sql.
-- Disposable isolated project ONLY; never shared preview or production.
-- Drops the archived_at column 09c added. Safe: on a fresh disposable
-- build the column holds only NULLs (no application writes archived
-- activities yet); any rows archived before rollback lose only the
-- archived flag, never the activity rows themselves.
-- ============================================================================

ALTER TABLE public.crm_activities DROP COLUMN IF EXISTS archived_at;
