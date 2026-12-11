-- ============================================================================
-- 09_verify_crm.sql — READ-ONLY inspection for migration 09.
-- Runs in Supabase SQL Editor or psql. Writes nothing, creates nothing.
-- Missing objects return FALSE instead of causing a query error.
-- Any FALSE result is a blocker. Run only after 09 applied to Preview.
-- ============================================================================

-- 1. All five tenant tables exist with org ownership ---------------------------
SELECT 'tables_present' AS check_name,
  (SELECT count(*) = 5 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')) AS ok;

SELECT 'org_id_present' AS check_name,
  (SELECT count(*) = 5 FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'org_id' AND udt_name = 'uuid'
      AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')) AS ok;

SELECT 'archived_at_present' AS check_name,
  (SELECT count(*) = 5 FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'archived_at'
      AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')) AS ok;

-- 2. Named CHECK constraints ----------------------------------------------------
-- Joined on names (never 'public.x'::regclass casts) so missing tables yield
-- FALSE instead of an invalid-relation error.
SELECT 'check_constraints' AS check_name,
  (SELECT COALESCE(array_agg(k.conname ORDER BY k.conname), ARRAY[]::name[]) = ARRAY[
    'contacts_channel_check',
    'crm_activities_single_parent_check',
    'crm_activities_type_check',
    'crm_leads_expected_value_check',
    'crm_leads_stage_check',
    'opportunities_est_kwp_check',
    'opportunities_est_value_check',
    'opportunities_status_check',
    'projects_confirmed_kwp_check',
    'projects_confirmed_value_check',
    'projects_est_kwp_check',
    'projects_est_value_check',
    'projects_provenance_check',
    'projects_status_check'
  ]::name[]
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
    AND k.contype = 'c') AS ok;

-- 3. Partial unique indexes (repeat-business + idempotency guards) ---------------
-- Two scope-by-active-record indexes (archived rows ignored) and two
-- idempotency-key indexes (all rows). Compared by predicate text, which the
-- migration writes explicitly — avoids int2vector comparison pitfalls.
SELECT 'partial_unique_scoped' AS check_name,
  (SELECT count(*) = 2 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND i.indisunique AND i.indpred IS NOT NULL
      AND pg_get_expr(i.indpred, i.indrelid) LIKE '%archived_at IS NULL%'
      AND c.relname IN ('opportunities', 'crm_leads')) AS ok,
  (SELECT count(*) = 2 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND i.indisunique AND i.indpred IS NOT NULL
      AND pg_get_expr(i.indpred, i.indrelid) LIKE '%idempotency_key IS NOT NULL%'
      AND c.relname IN ('crm_leads', 'projects')) AS keys_ok;

-- 4. Foreign keys: targets and ON DELETE behavior --------------------------------
-- Expected: 8 RESTRICT (org links, facility link, project links),
-- 2 SET NULL (crm_leads.contact_id + opportunity_id safety net),
-- 2 CASCADE (activities to their single parent), 0 default NO ACTION.
-- Matched on confdeltype codes to avoid int2vector comparisons.
SELECT 'fk_delete_actions' AS check_name,
  ((SELECT count(*) FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
      AND k.contype = 'f' AND k.confdeltype = 'r') = 8
   AND (SELECT count(*) FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
      AND k.contype = 'f' AND k.confdeltype = 'n') = 2
   AND (SELECT count(*) FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
      AND k.contype = 'f' AND k.confdeltype = 'c') = 2
   AND NOT EXISTS (SELECT 1 FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
      AND k.contype = 'f' AND k.confdeltype = 'a')) AS ok;

SELECT c.relname AS on_table, k.conname,
  pg_get_constraintdef(k.oid) AS definition
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
    AND k.contype = 'f'
  ORDER BY c.relname, k.conname;

-- 5. RLS enabled on all five tables ----------------------------------------------
SELECT 'rls_enabled' AS check_name,
  (SELECT count(*) = 5 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity) AS ok;

-- 6. Exactly the five intended SELECT policies, no USING (true) -------------------
SELECT 'policies_exact' AS check_name,
  (SELECT COALESCE(array_agg(policyname ORDER BY policyname), ARRAY[]::text[]) = ARRAY[
    'contacts_member_read',
    'crm_activities_member_read',
    'crm_leads_member_read',
    'opportunities_member_read',
    'projects_member_read'
  ] FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('contacts','opportunities','crm_leads','crm_activities','projects')) AS ok;

SELECT schemaname, tablename, policyname, cmd, roles, qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND policyname LIKE '%_member_read'
  ORDER BY tablename;
-- Eyeball: every qual must call is_org_member(org_id); none may be USING (true).

-- 7. RPCs: signatures, invoker rights, empty search_path --------------------------------
SELECT 'rpc_shape' AS check_name,
  (SELECT count(*) = 3 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT p.prosecdef
      AND p.proconfig = ARRAY['search_path=']::text[]
      AND ((p.proname = 'crm_convert_opportunity'
            AND pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, uuid, uuid, text')
        OR (p.proname = 'crm_convert_lead_to_project'
            AND pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, text, boolean, numeric, numeric, date')
        OR (p.proname = 'crm_merge_contacts'
            AND pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, uuid'))) AS ok;

-- 8. RPC grants: no PUBLIC/anon/authenticated, service_role only -------------------------
SELECT 'rpc_grants' AS check_name,
  (SELECT count(*) = 0 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public'
      AND routine_name IN ('crm_convert_opportunity','crm_convert_lead_to_project','crm_merge_contacts')
      AND grantee IN ('PUBLIC','anon','authenticated')) AS ok,
  (SELECT count(*) = 3 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public'
      AND routine_name IN ('crm_convert_opportunity','crm_convert_lead_to_project','crm_merge_contacts')
      AND grantee = 'service_role' AND privilege_type = 'EXECUTE') AS grants_ok;

-- 9. No new SECURITY DEFINER surface introduced by migration 09 ------------------------------
SELECT 'no_new_definer' AS check_name,
  (SELECT count(*) = 0 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND p.proname IN ('crm_convert_opportunity','crm_convert_lead_to_project','crm_merge_contacts')) AS ok;

-- ============================================================================
-- END — READ-ONLY VERIFICATION
-- ============================================================================
