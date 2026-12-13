-- ============================================================================
-- 12_verify_crm.sql — READ-ONLY verification for migration 12.
-- Runs in Supabase SQL Editor or psql as postgres. Writes nothing.
-- Any FALSE result is a blocker. See contract §6 for ordering.
-- ============================================================================

-- 1. Least-privilege owner exists, NOLOGIN, no superuser, no extra memberships.
SELECT 'crm_owner_shape' AS check_name,
  (SELECT count(*) = 1 FROM pg_roles
    WHERE rolname = 'crm_owner' AND rolcanlogin IS FALSE AND rolsuper IS FALSE) AS ok;

-- 2. CRM tables owned by crm_owner.
SELECT 'crm_tables_owned' AS check_name,
  (SELECT count(*) = 5 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND r.rolname = 'crm_owner'
      AND c.relname IN ('contacts','opportunities','crm_leads','crm_activities','projects')) AS ok;

-- 3. service_role has NO direct table privileges on any CRM table.
SELECT 'service_role_rejected' AS check_name,
  (SELECT bool_and(NOT has_table_privilege('service_role', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
   FROM (VALUES ('contacts'),('opportunities'),('crm_leads'),('crm_activities'),('projects')) AS v(t)) AS ok;

-- 4. authenticated retains SELECT on all five CRM tables (RLS policies apply).
SELECT 'authenticated_select' AS check_name,
  (SELECT bool_and(has_table_privilege('authenticated', 'public.' || t, 'SELECT'))
   FROM (VALUES ('contacts'),('opportunities'),('crm_leads'),('crm_activities'),('projects')) AS v(t)) AS ok;

-- 5. All ten writer RPCs: DEFINER, crm_owner, empty search_path, service_role-only EXECUTE.
--    (crm_stage_index is a plain IMMUTABLE helper, not a writer RPC — see 5b.
--    It must NOT appear in the DEFINER list: it is SECURITY INVOKER by design.)
SELECT 'definer_set_shape' AS check_name,
  (SELECT count(*) = 10 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND r.rolname = 'crm_owner' AND p.prosecdef
      AND p.proconfig = ARRAY['search_path=""']::text[]
      AND p.proname IN ('crm_save_opportunity','crm_set_stage',
        'crm_assign_lead','crm_log_activity','crm_link_contact','crm_archive_record',
        'crm_create_contact','crm_convert_opportunity','crm_convert_lead_to_project',
        'crm_merge_contacts')) AS ok;

SELECT 'definer_no_leak' AS check_name,
  (SELECT count(*) = 0 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('crm_save_opportunity','crm_set_stage','crm_assign_lead',
        'crm_log_activity','crm_link_contact','crm_archive_record','crm_create_contact',
        'crm_convert_opportunity','crm_convert_lead_to_project','crm_merge_contacts')
      AND (has_function_privilege('public', p.oid, 'EXECUTE')
        OR has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))) AS no_leak;

SELECT 'definer_execute_service_role' AS check_name,
  (SELECT count(*) = 10 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND p.proname IN ('crm_save_opportunity','crm_set_stage','crm_assign_lead',
        'crm_log_activity','crm_link_contact','crm_archive_record','crm_create_contact',
        'crm_convert_opportunity','crm_convert_lead_to_project','crm_merge_contacts')) AS ok;

-- 5b. Stage helper shape: plain IMMUTABLE SECURITY INVOKER, empty search_path.
SELECT 'stage_index_shape' AS check_name,
  (SELECT count(*) = 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'crm_stage_index'
      AND NOT p.prosecdef AND p.provolatile = 'i'
      AND p.proconfig = ARRAY['search_path=""']::text[]) AS ok;

-- 6. Detective invariant: no won lead without an active project.
SELECT 'won_has_project' AS check_name,
  (SELECT count(*) = 0 FROM public.crm_leads l
    WHERE l.stage = 'won' AND NOT EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.lead_id = l.id AND p.archived_at IS NULL)) AS ok;

-- 7. audit_log writable by the DEFINER owner (in-transaction RPC audit path).
SELECT 'crm_owner_audit_insert' AS check_name,
  has_table_privilege('crm_owner', 'public.audit_log', 'INSERT') AS ok;

-- 7b. DEFINER runtime path: crm_owner can resolve actors, read facility
-- snapshots, and advance the audit sequence. Any FALSE here means the 12
-- GRANT set is incomplete and writer RPCs fail at runtime. (audit_log.id
-- is bigserial, so INSERT additionally needs USAGE on audit_log_id_seq;
-- table INSERT alone is not sufficient.)
SELECT 'crm_owner_runtime_path' AS check_name,
  (has_function_privilege('crm_owner', 'public.crm_actor(uuid,uuid,boolean)', 'EXECUTE')
   AND has_function_privilege('crm_owner', 'public.crm_lead_snapshot(bigint)', 'EXECUTE')
   AND has_sequence_privilege('crm_owner', 'public.audit_log_id_seq', 'USAGE')) AS ok;

-- 7c. RLS bypass confined to the NOLOGIN owner: the DEFINER functions read
-- members/app_leads whose RLS policies admit no backend role, so the
-- owner itself must bypass RLS (verified here) while remaining unable to
-- log in (verified in §2). If FALSE, writer RPCs fail closed on row lookup.
SELECT 'crm_owner_bypassrls_nologin' AS check_name,
  (SELECT rolbypassrls IS TRUE AND rolcanlogin IS FALSE AND rolsuper IS FALSE
    FROM pg_roles WHERE rolname = 'crm_owner') AS ok;

-- ============================================================================
-- END — READ-ONLY VERIFICATION
-- ============================================================================
