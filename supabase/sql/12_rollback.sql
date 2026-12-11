-- ============================================================================
-- 12_rollback.sql — MANUAL-ONLY rollback for 12_crm_mutations.sql.
-- NEVER executed automatically. Disposable isolated project ONLY — never
-- shared preview or production.
--
-- What it restores: drops the 7 new 12 functions, re-deploys the three 09
-- RPCs from the frozen 09 bodies as SECURITY INVOKER owned by postgres
-- with the 09 grant set, reverses the REVOKEs (service_role brought back
-- to the pre-12 default grants), and drops the crm_owner role last.
--
-- Procedure (three ordered steps across TWO transactions — do NOT merge
-- them into one: the foundation file in step 2 carries its own
-- BEGIN/COMMIT):
--   1. Apply §1 of this file (seven DROPs) and COMMIT.
--   2. Re-apply supabase/sql/09_crm_foundation.sql as its own transaction
--      (idempotent; in effect recreates ONLY the three 09 RPCs — see §2).
--   3. Apply §§3-4 of this file (ownership/grant restore, conditional
--      crm_owner drop) and COMMIT.
-- The foundation file stays the single source of truth for the 09 bodies
-- (frozen text in supabase/sql/09b_crm_functions.v1.sql): no function body
-- is inlined or pasted anywhere in this rollback, so the redeploy cannot
-- drift from the frozen text.
-- Owner/grants snapshot (recorded at 12 apply time): tables owned by
-- postgres; functions SECURITY INVOKER owned by postgres; EXECUTE on all
-- three 09 RPCs granted to service_role only (09_verify_crm.sql §8).
-- ============================================================================

BEGIN;

-- 1. Drop the seven 12-only functions (exact signatures, no dependents).
DROP FUNCTION IF EXISTS public.crm_stage_index(text);
DROP FUNCTION IF EXISTS public.crm_save_opportunity(uuid, uuid, bigint, uuid, numeric, numeric);
DROP FUNCTION IF EXISTS public.crm_set_stage(uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.crm_assign_lead(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.crm_log_activity(uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.crm_link_contact(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.crm_archive_record(uuid, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.crm_create_contact(uuid, uuid, text, text, text, text, text);

-- 2. Re-deploy the three 09 RPCs as SECURITY INVOKER by re-applying the
--    foundation file as its OWN transaction (it carries its own
--    BEGIN at 09_crm_foundation.sql:32 and COMMIT at :484, so it must NOT
--    run nested inside this file's §1/§§3-4 transactions — a nested COMMIT
--    would commit the rollback early). The file is idempotent for every
--    object it touches (CREATE TABLE / INDEX IF NOT EXISTS, DROP POLICY
--    IF EXISTS + CREATE POLICY, CREATE OR REPLACE FUNCTION plus the §7
--    EXECUTE grant loop at :479-480), so re-running it recreates exactly
--    the three RPCs below with their frozen 09 bodies as SECURITY
--    INVOKER and is a no-op for the tables, indexes and policies it also
--    describes. Table data is untouched; the seven 12 functions stay
--    dropped (§1).
COMMIT; -- end of the step-1 transaction (the seven DROPs above).

--    OPERATOR, step 2 of 3 (disposable isolated project ONLY, as postgres):
--      psql "$TARGET_URL" -v ON_ERROR_STOP=1 \
--        -f supabase/sql/09_crm_foundation.sql
--    Expected: COMMIT. Spot-check before continuing (three rows, all
--    SECURITY INVOKER):
--      SELECT p.proname, NOT p.prosecdef AS is_invoker
--        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--        WHERE n.nspname = 'public' AND p.proname IN
--          ('crm_convert_opportunity','crm_convert_lead_to_project',
--           'crm_merge_contacts');
--    Do NOT paste individual function bodies anywhere: the foundation file
--    stays the single source of truth, so the redeploy cannot drift from
--    the frozen supabase/sql/09b_crm_functions.v1.sql text (on any doubt,
--    diff pg_get_functiondef output for the three RPCs against 09b).

BEGIN; -- start of the step-3 transaction (§§3-4 below: ownership/grants).

-- 3. Restore 09 ownership and grants.
ALTER TABLE public.contacts OWNER TO postgres;
ALTER TABLE public.opportunities OWNER TO postgres;
ALTER TABLE public.crm_leads OWNER TO postgres;
ALTER TABLE public.crm_activities OWNER TO postgres;
ALTER TABLE public.projects OWNER TO postgres;

GRANT ALL ON public.contacts TO anon, authenticated, service_role;
GRANT ALL ON public.opportunities TO anon, authenticated, service_role;
GRANT ALL ON public.crm_leads TO anon, authenticated, service_role;
GRANT ALL ON public.crm_activities TO anon, authenticated, service_role;
GRANT ALL ON public.projects TO anon, authenticated, service_role;

ALTER FUNCTION public.crm_convert_opportunity(uuid, uuid, uuid, uuid, text) OWNER TO postgres;
ALTER FUNCTION public.crm_convert_lead_to_project(uuid, uuid, text, boolean, numeric, numeric, date) OWNER TO postgres;
ALTER FUNCTION public.crm_merge_contacts(uuid, uuid, uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.crm_convert_opportunity(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_convert_opportunity(uuid, uuid, uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.crm_convert_lead_to_project(uuid, uuid, text, boolean, numeric, numeric, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_convert_lead_to_project(uuid, uuid, text, boolean, numeric, numeric, date) TO service_role;
REVOKE ALL ON FUNCTION public.crm_merge_contacts(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_merge_contacts(uuid, uuid, uuid) TO service_role;

-- 4. Drop the least-privilege role last (only if it owns nothing remaining).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE r.rolname = 'crm_owner'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE r.rolname = 'crm_owner'
  ) THEN
    DROP ROLE IF EXISTS crm_owner;
  ELSE
    RAISE NOTICE 'crm_owner still owns objects; role retained — review before dropping';
  END IF;
END $$;

COMMIT;

-- Post-rollback verification: re-run supabase/verify/09_verify_crm.sql
-- (full pass expected, including §7–§9 invoker state) on the disposable
-- project before considering the rollback complete.
