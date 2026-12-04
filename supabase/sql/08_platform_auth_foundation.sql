-- ============================================================================
-- 08_platform_auth_foundation.sql — Phase 1A multi-tenant security foundation
-- Status: AUTHORED, NOT APPLIED. Preview-first; see header gates.
--
-- APPLY GATES (all must pass before running against preview, let alone prod):
--  1. Target verified as preview ref sdqviulivyswrasldkgs (independent check).
--  2. Dashboard verification of live members/organizations/subscriptions
--     keys and policies (Gate C) reconciled against this file.
--  3. Production backup verified. Never run against production project
--     ocxlnsubntsrmexxpqwr.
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

-- --------------------------------------------------------------------------
-- 1. Role model. Platform admin is role='admin' WITH org_id IS NULL (matches
--    lib/viewer.ts isAdmin after 52ae88e). Organization roles live on rows
--    with org_id NOT NULL: owner (manages org + members + roles), admin
--    (manages members except owners, views seats), buyer (reads subscribed
--    content). The constraint below locks that separation in the database:
--    an organization row can never mint platform authority.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.members
    WHERE role NOT IN ('owner', 'admin', 'buyer')
  ) THEN
    RAISE EXCEPTION 'members.role holds values outside (owner, admin, buyer); reconcile before applying';
  END IF;
END $$;

ALTER TABLE public.members
  ADD CONSTRAINT members_role_check CHECK (role IN ('owner', 'admin', 'buyer'));

ALTER TABLE public.members
  ADD CONSTRAINT members_platform_separation_check CHECK (
    (role = 'admin' AND org_id IS NULL) OR
    (role IN ('owner', 'admin', 'buyer') AND org_id IS NOT NULL)
  );

-- --------------------------------------------------------------------------
-- 2. One membership row per user. Fail fast on duplicates instead of
--    guessing: the single known production row (admin, org_id NULL) passes.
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

ALTER TABLE public.members
  ADD CONSTRAINT members_user_id_unique UNIQUE (user_id);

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
-- 5. Organization-aware read policies for tenant-owned data.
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
DROP POLICY IF EXISTS reservation_requests_owner_read ON public.reservation_requests;
CREATE POLICY reservation_requests_owner_read ON public.reservation_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
