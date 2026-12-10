
-- ============================================================================
-- 08_verify_foundation.sql
-- READ-ONLY inspection for migration 08.
--
-- Runs in Supabase SQL Editor or psql.
-- Writes nothing and creates nothing.
-- Missing objects return FALSE instead of causing a query error.
-- Any FALSE result is a blocker.
-- ============================================================================

-- 1. Required tenant tables exist ---------------------------------------------

SELECT
  'tables_present' AS check_name,
  (
    SELECT count(*) = 4
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN (
        'members',
        'organizations',
        'subscriptions',
        'reservation_requests'
      )
  ) AS ok;


-- 2. Role + platform separation CHECK constraints -----------------------------

SELECT
  'check_constraints' AS check_name,
  (
    SELECT count(*) = 2
    FROM pg_constraint con
    JOIN pg_class tbl ON tbl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = 'public'
      AND tbl.relname = 'members'
      AND con.contype = 'c'
      AND con.conname IN (
        'members_role_check',
        'members_platform_separation_check'
      )
  ) AS ok;


-- 3. user_id uniqueness enforced exactly once -------------------------------
-- Accepts a single-column unique index or primary key on user_id.
-- Composite unique indexes do not count as coverage.

SELECT
  'user_id_unique_once' AS check_name,
  (
    SELECT count(*) = 1
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    JOIN pg_attribute a ON a.attrelid = tbl.oid
    WHERE ns.nspname = 'public'
      AND tbl.relname = 'members'
      AND i.indisunique
      AND i.indisvalid
      AND i.indisready
      AND i.indpred IS NULL
      AND i.indnkeyatts = 1
      AND a.attname = 'user_id'
      AND a.attnum = i.indkey[0]
  ) AS ok;


-- 4. Helper functions: SECURITY DEFINER + expected signatures -----------------

SELECT
  'helper_functions' AS check_name,
  (
    SELECT count(*) = 2
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('is_org_member', 'has_org_role')
      AND p.prosecdef
      -- NOTE (corrected): pg_get_function_identity_arguments includes
      -- declared parameter names, so the comparison must use the named
      -- form. Unnamed-only strings can never match and always read FALSE.
      AND pg_get_function_identity_arguments(p.oid)
          IN ('p_org_id uuid', 'p_org_id uuid, p_roles text[]')
  ) AS ok;


-- Inspect helper function security configuration manually.
-- Expected: prosecdef = true and proconfig contains search_path=

SELECT
  p.proname,
  p.prosecdef,
  p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('is_org_member', 'has_org_role');


-- 5. PUBLIC execute grants revoked --------------------------------------------

SELECT
  'helper_grants' AS check_name,
  (
    SELECT count(*) = 0
    FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public'
      AND routine_name IN ('is_org_member', 'has_org_role')
      AND grantee = 'PUBLIC'
  ) AS ok;


-- 6. audit_log exists, RLS enabled, no user-facing policies -------------------

SELECT
  'audit_log' AS check_name,
  (
    EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'audit_log'
        AND c.relkind IN ('r', 'p')
        AND c.relrowsecurity
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'audit_log'
    )
  ) AS ok;


-- 7. RLS enabled on all four tenant tables + exactly four expected policies --

SELECT
  'rls_and_policies' AS check_name,

  (
    SELECT count(*) = 4
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'organizations',
        'members',
        'subscriptions',
        'reservation_requests'
      )
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
  ) AS ok,

  (
    SELECT COALESCE(
      array_agg(policyname::text ORDER BY policyname::text),
      ARRAY[]::text[]
    ) = ARRAY[
      'members_org_read',
      'organizations_member_read',
      'reservation_requests_owner_read',
      'subscriptions_org_read'
    ]::text[]
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'organizations',
        'members',
        'subscriptions',
        'reservation_requests'
      )
  ) AS policies_ok;


-- 8. Inspect policy definitions -----------------------------------------------
-- Manually confirm no new policy uses USING (true).

SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  roles,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND policyname IN (
    'members_org_read',
    'organizations_member_read',
    'reservation_requests_owner_read',
    'subscriptions_org_read'
  )
ORDER BY tablename, policyname;

-- ============================================================================
-- END — READ-ONLY VERIFICATION
-- ============================================================================
