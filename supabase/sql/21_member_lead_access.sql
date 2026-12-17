-- ============================================================================
-- 21_member_lead_access.sql: run after 19. Safe to re-run. Undo with 21_rollback.
-- Lets a member (role 'buyer') finish the leads assigned to them:
--  - crm_set_stage: as in 12, but a member may also mark their own lead lost. A
--    reason is still required. Won, and moving backwards, stay with owners and admins.
--  - crm_add_lead_contact: adds a contact and links it to the lead in one step.
--    crm_create_contact (the shared contact list) stays owner and admin only.
-- Older app code keeps working: no signature changes.
-- ============================================================================
BEGIN;

GRANT CREATE ON SCHEMA public TO crm_owner;

CREATE OR REPLACE FUNCTION public.crm_set_stage(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid,
  p_stage text, p_lost_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_lead RECORD;
  v_old int; v_new int;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_lead_id IS NULL OR p_stage IS NULL THEN
    RAISE EXCEPTION 'org, actor, lead and stage are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  SELECT l.id, l.org_id, l.stage, l.owner_id, l.contact_id, l.expected_value_inr, l.expected_close_on, l.archived_at
    INTO v_lead FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lead not found'; END IF;
  -- Re-validate the actor under lock (closes the revoke window); later
  -- stage/role gates below consume this fresh role, not the pre-check one.
  -- (The lead row was already locked + checked above, so this SELECT ... INTO
  -- cannot overwrite v_lead or its NOT FOUND state.)
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin','buyer') THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  -- Terminal / reopen rules (contract §5): won never transitions out
  -- (corrections happen via repeat projects); lost reopens only to qualified.
  IF v_lead.stage = 'won' THEN RAISE EXCEPTION 'won leads are terminal; create a repeat project instead'; END IF;
  IF v_lead.stage = 'lost' AND p_stage <> 'qualified' THEN RAISE EXCEPTION 'lost leads may only reopen to qualified'; END IF;
  IF v_lead.org_id IS DISTINCT FROM p_org_id THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
  IF v_lead.archived_at IS NOT NULL THEN RAISE EXCEPTION 'lead is archived'; END IF;
  IF p_stage = 'won' THEN RAISE EXCEPTION 'direct won transition is not allowed'; END IF;
  v_old := public.crm_stage_index(v_lead.stage);
  v_new := public.crm_stage_index(p_stage);
  IF v_new < 0 THEN RAISE EXCEPTION 'unknown stage'; END IF;
  IF v_role = 'buyer' AND NOT (v_lead.owner_id IS NOT DISTINCT FROM p_actor_user_id) THEN
    RAISE EXCEPTION 'buyers may only move their assigned leads';
  END IF;
  IF v_role = 'buyer' AND (v_new <= v_old OR p_stage = 'won') THEN
    RAISE EXCEPTION 'buyers may only advance stages, never won';
  END IF;
  IF p_stage = 'qualified' AND v_lead.contact_id IS NULL THEN RAISE EXCEPTION 'qualification requires a contact'; END IF;
  IF p_stage = 'proposal' AND (v_lead.expected_value_inr IS NULL OR v_lead.expected_close_on IS NULL) THEN
    RAISE EXCEPTION 'proposal requires expected value and close date';
  END IF;
  IF p_stage = 'negotiation' AND v_lead.owner_id IS NULL THEN RAISE EXCEPTION 'negotiation requires an owner'; END IF;
  IF p_stage = 'lost' THEN
    IF p_lost_reason IS NULL OR btrim(p_lost_reason) = '' THEN RAISE EXCEPTION 'a lost reason is required'; END IF;
  END IF;
  UPDATE public.crm_leads SET stage = p_stage,
    lost_reason = CASE WHEN p_stage = 'lost' THEN p_lost_reason ELSE lost_reason END,
    updated_at = now() WHERE id = p_lead_id;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body, created_by)
    VALUES (p_org_id, p_lead_id, 'stage_change', 'Stage set to ' || p_stage, p_actor_user_id);
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'lead.stage', p_org_id, p_lead_id::text, v_lead.stage || ' -> ' || p_stage);
  RETURN jsonb_build_object('lead_id', p_lead_id, 'stage', p_stage);
END $$;

CREATE OR REPLACE FUNCTION public.crm_add_lead_contact(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_display_name text,
  p_phone text DEFAULT NULL, p_email text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_lead RECORD; v_id uuid; v_created boolean := false;
  v_name text := btrim(p_display_name); v_phone text := NULLIF(btrim(p_phone), ''); v_mail text := NULLIF(btrim(p_email), '');
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_lead_id IS NULL OR v_name IS NULL OR v_name = '' THEN
    RAISE EXCEPTION 'contact name is required';
  END IF;
  IF v_phone IS NULL AND v_mail IS NULL THEN RAISE EXCEPTION 'contact needs a phone number or an email'; END IF;
  SELECT l.id, l.org_id, l.owner_id, l.contact_id, l.archived_at INTO v_lead
    FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND OR v_lead.org_id IS DISTINCT FROM p_org_id OR v_lead.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'record belongs to a different organization';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin','buyer') THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND v_lead.owner_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only add contacts to their assigned leads';
  END IF;
  -- The lead's own contact sent again (a double tap or a retry) is kept, not duplicated.
  SELECT c.id INTO v_id FROM public.contacts c
    WHERE c.id = v_lead.contact_id AND c.archived_at IS NULL AND lower(btrim(c.display_name)) = lower(v_name)
      AND c.phone IS NOT DISTINCT FROM v_phone AND c.email IS NOT DISTINCT FROM v_mail;
  IF v_id IS NULL THEN
    INSERT INTO public.contacts (org_id, display_name, phone, email, source, created_by)
      VALUES (p_org_id, v_name, v_phone, v_mail, 'manual', p_actor_user_id) RETURNING id INTO v_id;
    UPDATE public.crm_leads SET contact_id = v_id, updated_at = now() WHERE id = p_lead_id;
    INSERT INTO public.crm_activities (org_id, lead_id, type, body, created_by)
      VALUES (p_org_id, p_lead_id, 'note', 'Contact added: ' || v_name, p_actor_user_id);
    INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
      VALUES (v_email, 'lead.contact_added', p_org_id, p_lead_id::text, v_id::text);
    v_created := true;
  END IF;
  RETURN jsonb_build_object('lead_id', p_lead_id, 'contact_id', v_id, 'created', v_created);
END $$;

ALTER FUNCTION public.crm_set_stage(uuid, uuid, uuid, text, text) OWNER TO crm_owner;
REVOKE ALL ON FUNCTION public.crm_set_stage(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_set_stage(uuid, uuid, uuid, text, text) TO service_role;
ALTER FUNCTION public.crm_add_lead_contact(uuid, uuid, uuid, text, text, text) OWNER TO crm_owner;
REVOKE ALL ON FUNCTION public.crm_add_lead_contact(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_add_lead_contact(uuid, uuid, uuid, text, text, text) TO service_role;
REVOKE CREATE ON SCHEMA public FROM crm_owner;
NOTIFY pgrst, 'reload schema';

COMMIT;
