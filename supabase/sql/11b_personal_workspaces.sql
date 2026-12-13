-- ============================================================================
-- 11b_personal_workspaces.sql: the CRM works for a person with no company.
-- Run after 09 + 09c and before 12. Additive and safe to re-run.
--
-- Every CRM row needs an owner (org_id). A person with no company gets a private
-- workspace: an organizations row whose personal_user_id is that person. Their
-- members row is NOT touched, so
--  - the platform admin row keeps org_id NULL (rule from 08);
--  - the person can still be invited into a company later.
-- Creating a company (app/onboarding) turns the personal workspace into that
-- company, so its CRM data comes along.
-- ============================================================================
BEGIN;

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS personal_user_id uuid
  REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS organizations_personal_user_unique
  ON public.organizations (personal_user_id) WHERE personal_user_id IS NOT NULL;

-- RLS helpers: same signatures as 08, plus the owner of a personal workspace.
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.members m WHERE m.org_id = p_org_id AND m.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = p_org_id AND o.personal_user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.members m
                 WHERE m.org_id = p_org_id AND m.user_id = auth.uid() AND m.role = ANY (p_roles))
      OR ('owner' = ANY (p_roles) AND EXISTS (
            SELECT 1 FROM public.organizations o WHERE o.id = p_org_id AND o.personal_user_id = auth.uid()));
$$;

-- Role and email of a user inside a workspace; no row when they do not belong.
-- p_lock holds the membership still until the calling transaction ends.
CREATE OR REPLACE FUNCTION public.crm_actor(p_org_id uuid, p_user_id uuid, p_lock boolean)
RETURNS TABLE (role text, email text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_lock THEN
    PERFORM 1 FROM public.members m WHERE m.user_id = p_user_id AND m.org_id = p_org_id FOR UPDATE;
    PERFORM 1 FROM public.organizations o WHERE o.id = p_org_id AND o.personal_user_id = p_user_id FOR SHARE;
  END IF;
  RETURN QUERY SELECT m.role, m.email FROM public.members m
    WHERE m.user_id = p_user_id AND m.org_id = p_org_id;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY SELECT 'owner'::text, m.email FROM public.organizations o
    LEFT JOIN public.members m ON m.user_id = o.personal_user_id
    WHERE o.id = p_org_id AND o.personal_user_id = p_user_id;
END $$;

-- What a saved opportunity remembers about its facility. Google Places and Solar
-- fields are left out on purpose: they may only be cached for 30 days.
CREATE OR REPLACE FUNCTION public.crm_lead_snapshot(p_lead_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'enterprise_name', a.enterprise_name, 'pincode', a.pincode, 'corporation', a.corporation,
    'district', a.district, 'address', a.address, 'activity', a.activity, 'nic_code', a.nic_code,
    'mca_cin', a.mca_cin, 'mca_status', a.mca_status, 'industrial_estate', a.industrial_estate,
    'verified_grade', a.verified_grade, 'verified_score', a.verified_score,
    'roof_id', a.roof_id, 'roof_sqft', a.roof_sqft, 'roof_est_kwp', a.roof_est_kwp)
  FROM public.app_leads a WHERE a.lead_id = p_lead_id;
$$;

-- The caller's workspace: their company if they have one, otherwise their
-- personal one, created on first use. The members row lock serialises callers.
CREATE OR REPLACE FUNCTION public.sc_ensure_personal_workspace(p_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid; v_email text;
BEGIN
  SELECT m.org_id, m.email INTO v_org, v_email FROM public.members m WHERE m.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account not found'; END IF;
  IF v_org IS NOT NULL THEN RETURN v_org; END IF;
  SELECT o.id INTO v_org FROM public.organizations o WHERE o.personal_user_id = p_user_id;
  IF FOUND THEN RETURN v_org; END IF;
  INSERT INTO public.organizations (name, personal_user_id)
    VALUES (COALESCE(NULLIF(v_email, ''), 'My workspace'), p_user_id) RETURNING id INTO v_org;
  INSERT INTO public.audit_log (actor_email, action, org_id) VALUES (v_email, 'workspace.personal_created', v_org);
  RETURN v_org;
END $$;

REVOKE ALL ON FUNCTION public.crm_actor(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_lead_snapshot(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sc_ensure_personal_workspace(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sc_ensure_personal_workspace(uuid) TO service_role;

COMMIT;
