-- ============================================================================
-- 00_verify_dashboard_views.sql — READ-ONLY verification for 00.
-- Runs in Supabase SQL Editor or psql. Writes nothing, creates nothing.
-- Any FALSE result is a blocker.
-- ============================================================================

-- 1. Object types and existence ------------------------------------------------
SELECT 'object_types' AS check_name,
  (SELECT count(*) = 2 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND ((c.relname = 'app_leads' AND c.relkind = 'v')
        OR (c.relname = 'pincode_stats' AND c.relkind = 'm'))) AS ok;

-- 2. security_invoker preserved on the plain view -------------------------------
SELECT 'app_leads_security_invoker' AS check_name,
  (SELECT c.reloptions = ARRAY['security_invoker=true']::text[]
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'app_leads') AS ok;

-- 3. Materialized-view unique index (CONCURRENTLY prerequisite) -----------------
SELECT 'pincode_stats_unique_index' AS check_name,
  (SELECT count(*) = 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'pincode_stats'
      AND indexname = 'pincode_stats_pk'
      AND indexdef LIKE '%UNIQUE%USING btree (pincode)%') AS ok;

-- 4. Function definition and configuration --------------------------------------
SELECT 'refresh_fn_shape' AS check_name,
  (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=""', 'statement_timeout=120s']::text[]
     AND pg_get_functiondef(p.oid) LIKE '%refresh materialized view concurrently public.pincode_stats%'
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'refresh_pincode_stats') AS ok;

-- 5. Owner and effective grants ---------------------------------------------------
SELECT 'owners_postgres' AS check_name,
  (SELECT count(*) = 3 FROM (
     SELECT pg_get_userbyid(c.relowner) AS o FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN ('app_leads', 'pincode_stats')
     UNION ALL
     SELECT pg_get_userbyid(p.proowner) FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'refresh_pincode_stats') s
   WHERE s.o = 'postgres') AS ok;

SELECT 'fn_execute_service_role_only' AS check_name,
  (SELECT count(*) = 0 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public' AND routine_name = 'refresh_pincode_stats'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')) AS ok_no_leak,
  (SELECT count(*) = 1 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public' AND routine_name = 'refresh_pincode_stats'
      AND grantee = 'service_role' AND privilege_type = 'EXECUTE') AS ok_grant;

-- 6. Relation ACLs match the versioned grants --------------------------------------
SELECT relname, relacl::text AS acl FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('app_leads', 'pincode_stats')
  ORDER BY relname;
-- Eyeball: both ACLs must equal
-- {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
-- Any deviation from this exact set is a blocker (no silent expansion, no silent narrowing).

-- ============================================================================
-- END — READ-ONLY VERIFICATION
-- ============================================================================
