-- ============================================================================
-- 16_deals_brand_proposals.sql: run after 12. Safe to re-run.
--  - crm_set_deal: deal value and close date, which the Proposal stage requires
--    and nothing could set before.
--  - crm_complete_activity: tick off a follow-up.
--  - brand_kits: one per workspace (our side of a proposal).
--  - proposals: one per workspace and facility lead (their side + the numbers).
-- Members read their own workspace under RLS. The server writes the two tables
-- with the service role, after requireOrgRole.
-- ============================================================================
BEGIN;

GRANT CREATE ON SCHEMA public TO crm_owner;

CREATE OR REPLACE FUNCTION public.crm_set_deal(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_value_inr numeric, p_close_on date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_role text; v_email text; v_lead RECORD;
BEGIN
  IF p_value_inr IS NOT NULL AND p_value_inr < 0 THEN RAISE EXCEPTION 'estimate must be non-negative'; END IF;
  SELECT l.id, l.org_id, l.stage, l.owner_id, l.archived_at INTO v_lead
    FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND OR v_lead.org_id IS DISTINCT FROM p_org_id OR v_lead.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'record belongs to a different organization';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND v_lead.owner_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only edit their assigned leads';
  END IF;
  IF v_lead.stage = 'won' THEN RAISE EXCEPTION 'won leads are terminal; create a repeat project instead'; END IF;
  UPDATE public.crm_leads SET expected_value_inr = p_value_inr, expected_close_on = p_close_on, updated_at = now()
    WHERE id = p_lead_id;
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'lead.deal', p_org_id, p_lead_id::text, concat_ws(' / ', p_value_inr, p_close_on));
  RETURN jsonb_build_object('lead_id', p_lead_id);
END $$;

CREATE OR REPLACE FUNCTION public.crm_complete_activity(
  p_org_id uuid, p_actor_user_id uuid, p_activity_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_role text; v_email text; v_act RECORD;
BEGIN
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  SELECT a.id, a.created_by, l.owner_id INTO v_act FROM public.crm_activities a
    LEFT JOIN public.crm_leads l ON l.id = a.lead_id
    WHERE a.id = p_activity_id AND a.org_id = p_org_id AND a.type = 'followup' AND a.archived_at IS NULL
    FOR UPDATE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
  IF v_role = 'buyer' AND v_act.created_by IS DISTINCT FROM p_actor_user_id
      AND v_act.owner_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only complete their own follow-ups';
  END IF;
  UPDATE public.crm_activities SET done_at = now() WHERE id = p_activity_id AND done_at IS NULL;
  INSERT INTO public.audit_log (actor_email, action, org_id, target)
    VALUES (v_email, 'followup.done', p_org_id, p_activity_id::text);
  RETURN jsonb_build_object('activity_id', p_activity_id);
END $$;

ALTER FUNCTION public.crm_set_deal(uuid, uuid, uuid, numeric, date) OWNER TO crm_owner;
ALTER FUNCTION public.crm_complete_activity(uuid, uuid, uuid) OWNER TO crm_owner;
REVOKE ALL ON FUNCTION public.crm_set_deal(uuid, uuid, uuid, numeric, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_complete_activity(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_set_deal(uuid, uuid, uuid, numeric, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_complete_activity(uuid, uuid, uuid) TO service_role;
REVOKE CREATE ON SCHEMA public FROM crm_owner;

-- Logos are small data URIs (the app caps the file at 300 KB) so a saved brochure
-- never depends on somebody else's website staying up.
CREATE TABLE IF NOT EXISTS public.brand_kits (
  org_id        uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_name  text, tagline text, about text,
  phone text, email text, website text, address text,
  logo          text CHECK (logo IS NULL OR (logo LIKE 'data:image/%' AND length(logo) <= 450000)),
  primary_color text CHECK (primary_color IS NULL OR primary_color ~ '^#[0-9a-f]{6}$'),
  accent_color  text CHECK (accent_color IS NULL OR accent_color ~ '^#[0-9a-f]{6}$'),
  price_per_kwp numeric CHECK (price_per_kwp > 0),
  tariff        numeric CHECK (tariff > 0),
  yield_kwh     numeric CHECK (yield_kwh > 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid
);

CREATE TABLE IF NOT EXISTS public.proposals (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  facility_lead_id bigint NOT NULL REFERENCES public.msme_leads(lead_id) ON DELETE RESTRICT,
  client_name text, contact_name text, client_website text,
  client_logo      text CHECK (client_logo IS NULL OR (client_logo LIKE 'data:image/%' AND length(client_logo) <= 450000)),
  client_color     text CHECK (client_color IS NULL OR client_color ~ '^#[0-9a-f]{6}$'),
  kwp              numeric CHECK (kwp > 0),
  price_per_kwp    numeric CHECK (price_per_kwp > 0),
  tariff           numeric CHECK (tariff > 0),
  yield_kwh        numeric CHECK (yield_kwh > 0),
  valid_until      date,
  note             text,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, facility_lead_id)
);

ALTER TABLE public.brand_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brand_kits, public.proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.brand_kits, public.proposals TO authenticated;
GRANT ALL ON public.brand_kits, public.proposals TO service_role;
DROP POLICY IF EXISTS brand_kits_member_read ON public.brand_kits;
CREATE POLICY brand_kits_member_read ON public.brand_kits FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS proposals_member_read ON public.proposals;
CREATE POLICY proposals_member_read ON public.proposals FOR SELECT TO authenticated USING (public.is_org_member(org_id));

COMMIT;
