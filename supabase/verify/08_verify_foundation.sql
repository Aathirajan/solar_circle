-- ============================================================================
-- 08_verify_foundation.sql — READ-ONLY inspection for migration 08.
-- Runs anywhere (SQL editor, psql). Writes nothing, creates nothing.
-- Compares the Preview database against every object 08 is supposed to
-- have created. Any row reporting OK = FALSE is a blocker.
-- ============================================================================

-- 1. Tenant tables exist -------------------------------------------------------
SELECT 'tables_present' AS check_name,
  (SELECT count(*) = 4 FROM (
    SELECT unnest(ARRAY['members','organizations','subscriptions','reservation_requests']) AS t
  ) x JOIN information_schema.tables it
    ON it.table_schema = 'public' AND it.table_name = x.t) AS ok;

-- 2. Role + separation CHECK constraints present --------------------------------
SELECT 'check_constraints' AS check_name,
  (SELECT count(*) = 2 FROM pg_constraint
    WHERE conrelid = 'public.members'::regclass
      AND conname IN ('members_role_check','members_platform_separation_check')) AS ok;

-- 3. user_id uniqueness enforced exactly once (PK or unique index, no dupes) ---
SELECT 'user_id_unique_once' AS check_name,
  (SELECT count(*) = 1 FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid
   WHERE i.indrelid = 'public.members'::regclass
     AND i.indisunique AND i.indpred IS NULL
     AND a.attname = 'user_id' AND a.attnum = ANY (string_to_array(i.indkey::text, ' ')::smallint[])) AS ok;

-- 4. Helper functions: SECURITY DEFINER, empty search_path ---------------------
SELECT 'helper_functions' AS check_name,
  (SELECT count(*) = 2 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('is_org_member','has_org_role')
     AND p.prosecdef
     AND pg_get_function_identity_arguments(p.oid) IN ('uuid','uuid, text[]')) AS ok;
-- Empty search_path shows as proconfig = {search_path=}; confirm manually:
SELECT proname, prosecdef, proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN ('is_org_member','has_org_role');

-- 5. Grants: PUBLIC revoked, authenticated + service_role kept -------------------
SELECT 'helper_grants' AS check_name,
  (SELECT count(*) = 0 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public'
      AND routine_name IN ('is_org_member','has_org_role')
      AND grantee = 'PUBLIC') AS ok;

-- 6. audit_log exists, RLS on, no user-facing policies -----------------------------
SELECT 'audit_log' AS check_name,
  (SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='audit_log')
   AND (SELECT relrowsecurity FROM pg_class WHERE oid='public.audit_log'::regclass)
   AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='audit_log')) AS ok;

-- 7. RLS enabled on tenant tables + exactly the four policies ----------------------
SELECT 'rls_and_policies' AS check_name,
  (SELECT count(*) = 4 FROM pg_class
    WHERE oid IN ('public.organizations','public.members','public.subscriptions','public.reservation_requests')::regclass
      AND relrowsecurity) AS ok,
  (SELECT array_agg(policyname ORDER BY policyname) = ARRAY['members_org_read','organizations_member_read','reservation_requests_owner_read','subscriptions_org_read']
     FROM pg_policies WHERE schemaname='public'
      AND tablename IN ('organizations','members','subscriptions','reservation_requests')) AS policies_ok;

-- 8. No USING (true) anywhere in the new policies (eyeball check) -------------------
SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname='public'
  AND policyname IN ('members_org_read','organizations_member_read','reservation_requests_owner_read','subscriptions_org_read');
