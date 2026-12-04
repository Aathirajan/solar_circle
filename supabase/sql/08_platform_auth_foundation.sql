-- ============================================================================
-- 08_platform_auth_foundation.sql — Phase 1A multi-tenant security foundation
-- Status: CORRECTED, NOT APPLIED. Preview-first; see header gates.
-- Run ONLY against preview ref sdqviulivyswrasldkgs. Never against production
-- ref ocxlnsubntsrmexxpqwr.
--
-- APPLY GATES (all must pass before running against preview, let alone prod):
--  1. Target verified as preview ref sdqviulivyswrasldkgs (independent check:
--     confirm the dashboard project context AND select current_setting(
--     'request.jwt.claim.sub', true) is empty / check the project URL).
--  2. Dashboard verification of live members/organizations/subscriptions
--     keys and policies (Gate C) reconciled against this file.
--  3. Production backup verified.
--
-- ATOMICITY: the whole file runs in one transaction. Any failure rolls back
-- everything, so the database can never be left half-migrated. Rerunning
-- after a failure is safe: every section is idempotent (DROP-then-ADD,
-- CREATE OR REPLACE, IF NOT EXISTS, conditional constraint creation).
--
-- DESIGN (see blueprint: shared corpus vs private tenant data)
--  Shared solar intelligence (pincodes, msme_leads, roofs, google_place_checks,
--  lead_roofs, solar_insights, visual_reviews, imagery_records, mca_companies,
--  industrial_estates, udyam_raw, nic_power, pipeline_*, api_caps, api_usage,
--  rate_limits) gets NO organization column and NO user-facing policy:
--  it is one global dataset, gated by application entitlements (see
--  lib/viewer.ts canSeePincode). Tenant-owned tables are organizations,
--  members, subscriptions, reservation_requests, and audit_log below.
--  Mutations stay on the service-role server path with app authorization
--  (lib/authz.ts); RLS policies below grant authenticated users read access
--  to their own organization's rows only. There is intentionally no
--  INSERT/UPDATE/DELETE policy: writes without a policy are denied, so all
--  writes must keep flowing through authorized Server Actions.
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Tenant tables must exist. Preview restores intentionally excluded
--    operational tables, so fail fast with a named cause instead of a
--    cryptic missing-relation error halfway through.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'members')
    THEN RAISE EXCEPTION 'public.members is absent: restore or version the dashboard app tables before applying 08';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organizations')
    THEN RAISE EXCEPTION 'public.organizations is absent: restore or version the dashboard app tables before applying 08';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'subscriptions')
    THEN RAISE EXCEPTION 'public.subscriptions is absent: restore or version the dashboard app tables before applying 08';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'reservation_requests')
    THEN RAISE EXCEPTION 'public.reservation_requests is absent: restore or version the dashboard app tables before applying 08';
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 1. Role model. Platform admin is role='admin' WITH org_id IS NULL (matches
--    lib/viewer.ts isAdmin after 52ae88e). Organization roles live on rows
--    with org_id NOT NULL: owner (manages org + members + roles), admin
--    (manages members except owners, views seats), buyer (reads subscribed
--    content). Rerunnable: DROP first so definition updates apply cleanly.
-- --------------------------------------------------------------------------
-- Pre-checks fail fast with named causes instead of cryptic ADD failures.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.members
    WHERE role NOT IN ('owner', 'admin', 'buyer')
  ) THEN
    RAISE EXCEPTION 'members.role holds values outside (owner, admin, buyer); reconcile before applying';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.members
    WHERE NOT ((org_id IS NULL AND role IN ('admin', 'buyer'))
            OR (org_id IS NOT NULL AND role IN ('owner', 'admin', 'buyer')))
  ) THEN
    RAISE EXCEPTION 'members rows violate the platform-separation rule (admin/buyer unlinked, or owner/admin/buyer linked); reconcile before applying';
  END IF;
END $$;

-- Replace the role model by CONTENT, not by name: the dashboard-era CHECK
-- (observed as members_role_check on admin/buyer only) is dropped along
-- with any other role-mentioning CHECK, whatever it is called. Rerunning
-- drops this section's own canonical constraints first, then recreates
-- them, so definition updates apply cleanly.
DO $$
DECLARE r record;
BEGIN
  -- \y is a word boundary: matches the role column, not e.g. 'enrollment'.
  FOR r IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.members'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) ~* '\yrole\y'
  LOOP
    EXECUTE format('ALTER TABLE public.members DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.members
  ADD CONSTRAINT members_role_check CHECK (role IN ('owner', 'admin', 'buyer'));

-- Unlinked first-login rows are role='buyer' WITH org_id IS NULL (created by
-- lib/viewer.ts on first sign-in). They must keep working, so the check
-- permits admin-NULL (platform), buyer-NULL (unlinked) and any role with an
-- org. Platform authority stays admin-NULL-only in getViewer().isAdmin.
ALTER TABLE public.members
  ADD CONSTRAINT members_platform_separation_check CHECK (
    (org_id IS NULL AND role IN ('admin', 'buyer')) OR
    (org_id IS NOT NULL AND role IN ('owner', 'admin', 'buyer'))
  );

-- --------------------------------------------------------------------------
-- 2. One membership row per user. Fail fast on duplicates instead of
--    guessing: the single known production row (admin, org_id NULL) passes.
--    Skip when a unique index or primary key already enforces user_id, so a
--    rerun — or a live schema where user_id is already the primary key —
--    does not pile a redundant second index on the table.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT user_id FROM public.members
    GROUP BY user_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate members.user_id rows exist; deduplicate before applying';
  END IF;
END $$;

ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_user_id_unique;
DO $$
DECLARE
  v_attnum smallint;
  v_covered boolean;
BEGIN
  SELECT a.attnum INTO v_attnum FROM pg_attribute a
    WHERE a.attrelid = 'public.members'::regclass AND a.attname = 'user_id';
  IF v_attnum IS NULL THEN
    RAISE EXCEPTION 'public.members.user_id column missing; reconcile the dashboard schema before applying 08';
  END IF;
  -- NOTE: int2vector uses 0-based subscripting; indnatts = 1 pins this to
  -- single-column indexes so a composite unique cannot masquerade as coverage.
  SELECT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.members'::regclass
      AND i.indisunique
      AND i.indnatts = 1
      AND i.indkey[0] = v_attnum
      AND i.indpred IS NULL
  ) INTO v_covered;
  IF NOT v_covered THEN
    ALTER TABLE public.members ADD CONSTRAINT members_user_id_unique UNIQUE (user_id);
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 3. Safe membership helpers. SECURITY DEFINER with a fixed empty search
--    path so RLS policies can call them without recursive policy evaluation.
--    With no session (anon), auth.uid() is null and both return false.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.org_id = p_org_id AND m.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.org_id = p_org_id AND m.user_id = auth.uid() AND m.role = ANY (p_roles)
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_org_member(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_org_role(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_org_role(uuid, text[]) TO authenticated, service_role;

-- --------------------------------------------------------------------------
-- 4. Audit log. Service-role writes only (no user-facing policy, consistent
--    with the existing RLS-on-no-policies posture). Reads stay behind the
--    platform-admin app gate. Never stores keys, passwords or tokens: the
--    application layer (lib/authz.ts audit()) only passes actor, action,
--    target and non-sensitive metadata.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz DEFAULT now() NOT NULL,
  actor_email text,
  action      text NOT NULL,
  org_id      uuid,
  target      text,
  detail      text
);
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS audit_log_org_time ON public.audit_log (org_id, created_at DESC);

-- --------------------------------------------------------------------------
-- 5. Enforce RLS explicitly (idempotent) instead of assuming dashboard state,
--    then install the organization-aware read policies.
-- --------------------------------------------------------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_requests ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- 6. Organization-aware read policies for tenant-owned data.
--    - Authenticated users read rows of organizations they belong to.
--    - No INSERT/UPDATE/DELETE policy: authenticated writes are denied by
--      default and must keep flowing through authorized Server Actions.
--    - No USING (true) anywhere. No anon policies: public reservation intake
--      already writes via the service-role server path.
--    - Platform operators act through the service role (bypasses RLS), gated
--      by lib/authz.ts requirePlatformAdmin, never by these policies.
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS organizations_member_read ON public.organizations;
CREATE POLICY organizations_member_read ON public.organizations
  FOR SELECT TO authenticated
  USING (public.is_org_member(id));

DROP POLICY IF EXISTS members_org_read ON public.members;
CREATE POLICY members_org_read ON public.members
  FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.is_org_member(org_id));

DROP POLICY IF EXISTS subscriptions_org_read ON public.subscriptions;
CREATE POLICY subscriptions_org_read ON public.subscriptions
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

-- NOTE: reservation_requests has no org_id column (requester-scoped by
-- user_id, set server-side from the session in app/p/[pincode]/actions.ts).
-- Rows with user_id NULL (anonymous requests) stay visible to the service
-- role only — the admin console reads through requirePlatformAdmin.
DROP POLICY IF EXISTS reservation_requests_owner_read ON public.reservation_requests;
CREATE POLICY reservation_requests_owner_read ON public.reservation_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

COMMIT;
