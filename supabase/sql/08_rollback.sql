-- ============================================================================
-- 08_rollback.sql — MANUAL-ONLY rollback for 08_platform_auth_foundation.sql.
-- NEVER executed automatically. Run ONLY on the disposable isolated project,
-- never on shared preview or production. Export audit_log first: dropping
-- the table destroys its rows (irreversible — see contract §6).
-- Reverse dependency order: policies, helpers, indexes, constraints, table.
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS organizations_member_read ON public.organizations;
DROP POLICY IF EXISTS members_org_read ON public.members;
DROP POLICY IF EXISTS subscriptions_org_read ON public.subscriptions;
DROP POLICY IF EXISTS reservation_requests_owner_read ON public.reservation_requests;

REVOKE ALL ON FUNCTION public.is_org_member(uuid) FROM authenticated, service_role;
REVOKE ALL ON FUNCTION public.has_org_role(uuid, text[]) FROM authenticated, service_role;
DROP FUNCTION IF EXISTS public.is_org_member(uuid);
DROP FUNCTION IF EXISTS public.has_org_role(uuid, text[]);

DROP INDEX IF EXISTS public.audit_log_org_time;

ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_user_id_unique;
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_platform_separation_check;
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_role_check;

-- IRREVERSIBLE: audit rows are lost. Export before running.
DROP TABLE IF EXISTS public.audit_log;

COMMIT;
