-- ============================================================================
-- 19_solar_sales.sql: run after 16. Safe to re-run. Additive: one table, one
-- nullable column, two functions. Undo with 19_rollback.
--  - crm_solar: what a solar sale needs to know about one lead (interest, bill,
--    load, roof, money) and the date each step was reached, up to commissioning.
--  - crm_activities.outcome: how a call went.
--  - crm_log_call: one call = timeline entry + interest + follow-up, and moves a
--    new lead to Contacted once somebody has actually been spoken to.
--  - crm_set_solar: saves any of the crm_solar fields; fields not sent are kept.
-- Members read their own workspace under RLS. Writes go only through the two
-- functions, which apply the same actor rules as 12 and 16.
-- ============================================================================
BEGIN;

GRANT CREATE ON SCHEMA public TO crm_owner;

ALTER TABLE public.crm_activities ADD COLUMN IF NOT EXISTS outcome text;
ALTER TABLE public.crm_activities DROP CONSTRAINT IF EXISTS crm_activities_outcome_check;
ALTER TABLE public.crm_activities ADD CONSTRAINT crm_activities_outcome_check
  CHECK (outcome IS NULL OR outcome IN ('connected','callback','no_answer','switched_off','wrong_number'));

CREATE TABLE IF NOT EXISTS public.crm_solar (
  lead_id             uuid PRIMARY KEY REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  org_id              uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  -- qualification
  interest            text CHECK (interest IN ('hot','warm','cold','not_interested')),
  decision_maker      text,
  timeline            text CHECK (timeline IN ('now','3_months','6_months','later')),
  finance             text CHECK (finance IN ('own_funds','loan','opex','undecided')),
  competitor          text,
  -- electricity
  monthly_bill_inr    numeric CHECK (monthly_bill_inr >= 0),
  monthly_units       numeric CHECK (monthly_units >= 0),
  sanctioned_load_kva numeric CHECK (sanctioned_load_kva > 0),
  connection          text CHECK (connection IN ('ht','lt')),
  eb_number           text,
  -- site
  roof_owner          text CHECK (roof_owner IN ('owned','rented')),
  roof_type           text CHECK (roof_type IN ('concrete','metal_sheet','cement_sheet','tiled','ground','mixed')),
  -- sales steps
  bill_received_on    date,
  site_visit_on       date,
  proposal_sent_on    date,
  -- after the sale
  agreement_on        date,
  advance_on          date,
  discom_applied_on   date,
  discom_approved_on  date,
  installed_on        date,
  inspected_on        date,
  meter_on            date,
  commissioned_on     date,
  final_payment_on    date,
  updated_by          uuid,
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_solar_org_idx ON public.crm_solar (org_id);
ALTER TABLE public.crm_solar OWNER TO crm_owner;
ALTER TABLE public.crm_solar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_solar FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.crm_solar TO authenticated;
DROP POLICY IF EXISTS crm_solar_member_read ON public.crm_solar;
CREATE POLICY crm_solar_member_read ON public.crm_solar FOR SELECT TO authenticated USING (public.is_org_member(org_id));

CREATE OR REPLACE FUNCTION public.crm_set_solar(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_fields jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_role text; v_email text; v_lead RECORD; v_row public.crm_solar;
BEGIN
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'required details are missing'; END IF;
  SELECT l.id, l.org_id, l.owner_id, l.archived_at INTO v_lead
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
  -- The lead row lock above serialises writers, so read-merge-replace is safe.
  SELECT * INTO v_row FROM public.crm_solar s WHERE s.lead_id = p_lead_id;
  v_row := jsonb_populate_record(v_row, p_fields);
  v_row.lead_id := p_lead_id; v_row.org_id := p_org_id;
  v_row.updated_by := p_actor_user_id; v_row.updated_at := now();
  DELETE FROM public.crm_solar s WHERE s.lead_id = p_lead_id;
  INSERT INTO public.crm_solar SELECT (v_row).*;
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'lead.solar', p_org_id, p_lead_id::text, (SELECT string_agg(k, ',') FROM jsonb_object_keys(p_fields) k));
  RETURN jsonb_build_object('lead_id', p_lead_id);
END $$;

CREATE OR REPLACE FUNCTION public.crm_log_call(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_outcome text,
  p_interest text DEFAULT NULL, p_note text DEFAULT '', p_follow_up_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_role text; v_email text; v_lead RECORD; v_id uuid; v_moved boolean := false;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('connected','callback','no_answer','switched_off','wrong_number') THEN
    RAISE EXCEPTION 'required call result is missing';
  END IF;
  SELECT l.id, l.org_id, l.stage, l.owner_id, l.archived_at INTO v_lead
    FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND OR v_lead.org_id IS DISTINCT FROM p_org_id OR v_lead.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'record belongs to a different organization';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND v_lead.owner_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only log on their assigned leads';
  END IF;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body, outcome, created_by)
    VALUES (p_org_id, p_lead_id, 'call', COALESCE(p_note, ''), p_outcome, p_actor_user_id) RETURNING id INTO v_id;
  IF p_interest IS NOT NULL THEN
    PERFORM public.crm_set_solar(p_org_id, p_actor_user_id, p_lead_id, jsonb_build_object('interest', p_interest));
  END IF;
  IF p_follow_up_at IS NOT NULL THEN
    INSERT INTO public.crm_activities (org_id, lead_id, type, body, due_at, created_by)
      VALUES (p_org_id, p_lead_id, 'followup', 'Call again', p_follow_up_at, p_actor_user_id);
  END IF;
  IF v_lead.stage = 'new' AND p_outcome IN ('connected','callback') THEN
    UPDATE public.crm_leads SET stage = 'contacted', updated_at = now() WHERE id = p_lead_id;
    INSERT INTO public.crm_activities (org_id, lead_id, type, body, created_by)
      VALUES (p_org_id, p_lead_id, 'stage_change', 'Stage set to contacted', p_actor_user_id);
    v_moved := true;
  END IF;
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'call.logged', p_org_id, p_lead_id::text, p_outcome);
  RETURN jsonb_build_object('activity_id', v_id, 'moved', v_moved);
END $$;

ALTER FUNCTION public.crm_set_solar(uuid, uuid, uuid, jsonb) OWNER TO crm_owner;
ALTER FUNCTION public.crm_log_call(uuid, uuid, uuid, text, text, text, timestamptz) OWNER TO crm_owner;
REVOKE ALL ON FUNCTION public.crm_set_solar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_log_call(uuid, uuid, uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_set_solar(uuid, uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_log_call(uuid, uuid, uuid, text, text, text, timestamptz) TO service_role;
REVOKE CREATE ON SCHEMA public FROM crm_owner;
NOTIFY pgrst, 'reload schema';

COMMIT;
