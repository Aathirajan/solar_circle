-- ============================================================================
-- 13_verify_trials.sql — READ-ONLY checks for migration 13. Writes nothing.
-- Runs in the Supabase SQL Editor or psql as postgres.
-- Section 0 runs BEFORE applying 13; sections 1-3 AFTER. Any FALSE is a blocker.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. PRE-APPLY (read-only)
-- --------------------------------------------------------------------------

-- 0a. Live exclusive reservations that would collide with the new unique index.
--     Expected: zero rows. Any row => resolve by hand; 13 refuses to apply.
SELECT pincode, count(*) AS live_exclusive_rows, array_agg(id) AS ids
  FROM public.reservation_requests
 WHERE seat = 'exclusive' AND status IN ('held', 'active')
 GROUP BY pincode HAVING count(*) > 1;

-- 0b. Status values in use today (informational: 'held'/'active' are new).
SELECT status, seat, count(*) FROM public.reservation_requests GROUP BY 1, 2 ORDER BY 1, 2;

-- 0c. Trial coverage: pincodes by number of tier 1-3 candidates (VA/VB, roof
--     matched, not closed, not already solar). Informational.
SELECT pincode, count(*) AS tier123_candidates
  FROM public.app_leads
 WHERE verified_grade IN ('VA', 'VB')
   AND roof_id IS NOT NULL
   AND COALESCE(upper(google_status), '') NOT IN ('CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY')
   AND COALESCE(satellite_grade, '') <> 'Already solar'
 GROUP BY pincode
 ORDER BY tier123_candidates ASC
 LIMIT 50;

-- 0d. Distinct existing_solar values (the app treats yes/panel/installed/present as existing solar).
SELECT existing_solar, count(*) FROM public.visual_reviews GROUP BY 1 ORDER BY 2 DESC;

-- --------------------------------------------------------------------------
-- 1. trial_shares shape and privileges (POST-APPLY)
-- --------------------------------------------------------------------------
SELECT 'trial_shares_exists' AS check_name,
  to_regclass('public.trial_shares') IS NOT NULL AS ok;

SELECT 'trial_shares_rls_on' AS check_name,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.trial_shares'::regclass) AS ok;

SELECT 'trial_shares_no_policies' AS check_name,
  (SELECT count(*) = 0 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'trial_shares') AS ok;

SELECT 'trial_shares_no_client_privileges' AS check_name,
  NOT has_table_privilege('anon', 'public.trial_shares', 'SELECT,INSERT,UPDATE,DELETE')
  AND NOT has_table_privilege('authenticated', 'public.trial_shares', 'SELECT,INSERT,UPDATE,DELETE') AS ok;

SELECT 'trial_shares_service_role_rw' AS check_name,
  has_table_privilege('service_role', 'public.trial_shares', 'SELECT,INSERT,UPDATE') AS ok;

SELECT 'trial_shares_service_role_minimal' AS check_name,
  NOT has_table_privilege('service_role', 'public.trial_shares', 'DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS ok;

SELECT 'trial_shares_columns' AS check_name,
  (SELECT count(*) = 14 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trial_shares'
      AND column_name IN ('id','token','pincode','lead_ids','substitute_note','phone','company',
        'contact_name','sent_by','created_at','expires_at','first_opened_at','view_count','last_opened_at')) AS ok;

SELECT 'trial_shares_expiry_7_days' AS check_name,
  (SELECT column_default LIKE '%7 days%' FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trial_shares' AND column_name = 'expires_at') AS ok;

SELECT 'trial_shares_indexes' AS check_name,
  (SELECT count(*) = 2 FROM pg_indexes WHERE schemaname = 'public'
    AND indexname IN ('trial_shares_pincode', 'trial_shares_lead_ids')) AS ok;

SELECT 'trial_shares_lead_ids_gin' AS check_name,
  (SELECT indexdef ILIKE '%USING gin%' FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'trial_shares_lead_ids') AS ok;

-- --------------------------------------------------------------------------
-- 2. sc_trial_open: DEFINER, empty search_path, service_role-only EXECUTE
-- --------------------------------------------------------------------------
SELECT 'sc_trial_open_shape' AS check_name,
  (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=""']::text[]
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'sc_trial_open') AS ok;

SELECT 'sc_trial_open_grants' AS check_name,
  has_function_privilege('service_role', 'public.sc_trial_open(text, boolean)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.sc_trial_open(text, boolean)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.sc_trial_open(text, boolean)', 'EXECUTE') AS ok;

-- --------------------------------------------------------------------------
-- 3. reservation_requests additions
-- --------------------------------------------------------------------------
SELECT 'reservation_requests_new_columns_nullable' AS check_name,
  (SELECT count(*) = 3 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'reservation_requests'
      AND column_name IN ('source', 'trial_share_id', 'hold_until') AND is_nullable = 'YES') AS ok;

SELECT 'reservation_requests_trial_fk' AS check_name,
  (SELECT count(*) = 1 FROM pg_constraint
    WHERE conrelid = 'public.reservation_requests'::regclass AND contype = 'f'
      AND confrelid = 'public.trial_shares'::regclass) AS ok;

SELECT 'one_request_per_trial_share' AS check_name,
  (SELECT indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%trial_share_id IS NOT NULL%'
     FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'reservation_requests_trial_share') AS ok;

SELECT 'live_exclusive_unique_index' AS check_name,
  (SELECT indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%exclusive%'
          AND indexdef ILIKE '%held%' AND indexdef ILIKE '%active%'
     FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'reservation_requests_live_exclusive_pin') AS ok;

-- Informational (13 does not change it): compare with the value recorded before applying.
SELECT 'reservation_requests_rls_enabled_info' AS check_name,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reservation_requests'::regclass) AS value;
