-- ============================================================================
-- 09c_crm_activities_archived.sql — adds the archived_at column that 09's
-- own guards (09_crm_foundation.sql:101-110) and 09_verify_crm.sql §2
-- require on all five CRM tables, but that 09 as authored omits on
-- crm_activities. 09 itself stays byte-identical (see frozen 09b + hashes).
--
-- Status: AUTHORED, NOT APPLIED. Runs once, immediately after 09 and
-- before 10/11/12, on the disposable isolated project first; never shared
-- preview or production without S1 verification. Idempotent (IF NOT EXISTS).
--
-- Scope note: only archived_at is added. crm_activities also lacks
-- updated_at, but no RPC or verifier touches it (activities are
-- append-only; corrections are new rows), so it is deliberately left out.
-- ============================================================================

ALTER TABLE public.crm_activities ADD COLUMN IF NOT EXISTS archived_at timestamptz;
