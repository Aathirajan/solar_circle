-- ============================================================================
-- 00b_verify_tenant_tables.sql -- READ-ONLY verification for 00b.
-- Runs in the Supabase dashboard SQL editor or psql. Writes nothing.
-- Run AFTER 00b, BEFORE 08. Any FALSE result is a blocker.
-- ============================================================================

-- 1. All four tenant tables exist ---------------------------------------------
SELECT 'tables_present' AS check_name,
  (SELECT count(*) = 4 FROM information_schema.tables
    WHERE table_schema = 'public'
    AND table_name IN ('organizations','members','subscriptions','reservation_requests')) AS ok;

-- 2. Exact columns and types (07 snapshot verbatim; 30 columns total) --------
WITH expected(table_name, column_name, udt_name) AS (
  VALUES
    ('organizations', 'id', 'uuid'),
    ('organizations', 'name', 'text'),
    ('organizations', 'phone', 'text'),
    ('organizations', 'gstin', 'text'),
    ('organizations', 'created_at', 'timestamptz'),
    ('members', 'user_id', 'uuid'),
    ('members', 'org_id', 'uuid'),
    ('members', 'email', 'text'),
    ('members', 'role', 'text'),
    ('members', 'created_at', 'timestamptz'),
    ('subscriptions', 'id', 'uuid'),
    ('subscriptions', 'org_id', 'uuid'),
    ('subscriptions', 'pincode', 'text'),
    ('subscriptions', 'seat', 'text'),
    ('subscriptions', 'price_monthly', 'int4'),
    ('subscriptions', 'status', 'text'),
    ('subscriptions', 'starts_on', 'date'),
    ('subscriptions', 'ends_on', 'date'),
    ('subscriptions', 'created_at', 'timestamptz'),
    ('reservation_requests', 'id', 'uuid'),
    ('reservation_requests', 'pincode', 'text'),
    ('reservation_requests', 'seat', 'text'),
    ('reservation_requests', 'company', 'text'),
    ('reservation_requests', 'contact_name', 'text'),
    ('reservation_requests', 'phone', 'text'),
    ('reservation_requests', 'email', 'text'),
    ('reservation_requests', 'message', 'text'),
    ('reservation_requests', 'user_id', 'uuid'),
    ('reservation_requests', 'status', 'text'),
    ('reservation_requests', 'created_at', 'timestamptz')
)
SELECT 'columns_exact' AS check_name,
  (SELECT count(*) = 0 FROM ((SELECT * FROM expected) EXCEPT (SELECT table_name, column_name, udt_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('organizations','members','subscriptions','reservation_requests'))) AS d)
  AND (SELECT count(*) = 0 FROM ((SELECT table_name, column_name, udt_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('organizations','members','subscriptions','reservation_requests')) EXCEPT (SELECT * FROM expected)) AS d) AS ok;

-- 3. Primary keys exactly on the three id tables, none on members -------
-- (members identity is owned by 08; asserting absence locks that in)
SELECT 'pk_shape' AS check_name,
  (SELECT count(*) = 3 FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND k.contype = 'p'
    AND c.relname IN ('organizations','subscriptions','reservation_requests')) AS three_pks,
  (SELECT count(*) = 0 FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND k.contype = 'p' AND c.relname = 'members') AS no_members_pk;

-- 4. Defaults: gen_random_uuid() on ids, now() on created_at ---------------
SELECT 'defaults_present' AS check_name,
  (SELECT count(*) = 3 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND ((table_name, column_name) IN (('organizations','id'),('subscriptions','id'),('reservation_requests','id')))
      AND column_default LIKE '%gen_random_uuid()%' ) AS ids_defaulted,
  (SELECT count(*) = 4 FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'created_at'
      AND table_name IN ('organizations','members','subscriptions','reservation_requests')
      AND column_default LIKE '%now()%' ) AS created_defaulted;

-- 5. Grants: authenticated SELECT, service_role full, anon none -------------
SELECT 'grants' AS check_name,
  (SELECT bool_and(has_table_privilege('authenticated', 'public.' || t, 'SELECT'))
    FROM (VALUES ('organizations'),('members'),('subscriptions'),('reservation_requests')) AS v(t)) AS auth_select,
  (SELECT bool_and(has_table_privilege('service_role', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE'))
    FROM (VALUES ('organizations'),('members'),('subscriptions'),('reservation_requests')) AS v(t)) AS svc_all,
  (SELECT NOT bool_or(has_table_privilege('anon', 'public.' || t, 'SELECT'))
    FROM (VALUES ('organizations'),('members'),('subscriptions'),('reservation_requests')) AS v(t)) AS anon_denied;

-- 6. No FKs, no policies, RLS still off (08 owns all three) -------------------
SELECT 'no_fk_no_rls_yet' AS check_name,
  (SELECT count(*) = 0 FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND k.contype = 'f'
      AND c.relname IN ('organizations','members','subscriptions','reservation_requests')) AS no_fks,
  (SELECT count(*) = 0 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('organizations','members','subscriptions','reservation_requests')) AS no_policies,
  (SELECT count(*) = 0 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relrowsecurity
      AND c.relname IN ('organizations','members','subscriptions','reservation_requests')) AS rls_off;

-- ============================================================================
-- END -- READ-ONLY VERIFICATION
-- ===========================================================================
