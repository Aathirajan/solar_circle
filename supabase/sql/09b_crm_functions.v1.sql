-- ============================================================================
-- 09b_crm_functions.v1.sql — FROZEN verbatim copies of the three 09 RPCs.
-- Reference only: never applied standalone. Source: supabase/sql/09_crm_foundation.sql
-- (09 bodies + owner + grants snapshot).
-- Function names/signatures/owners/grants recorded in M2_ARCHITECTURE_CONTRACT.md §6.
-- Any difference from the source file is a blocker — verify with the §6 sequence.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.crm_convert_opportunity(
  p_org_id uuid, p_opportunity_id uuid, p_owner_id uuid DEFAULT NULL,
  p_contact_id uuid DEFAULT NULL, p_idempotency_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_opp RECORD; v_existing RECORD; v_lead_id uuid;
BEGIN
  IF p_org_id IS NULL OR p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'org and opportunity are required';
  END IF;
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'a non-empty idempotency key is required';
  END IF;
  SELECT o.id, o.org_id, o.status, o.archived_at INTO v_opp
    FROM public.opportunities o WHERE o.id = p_opportunity_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'opportunity not found'; END IF;
  IF v_opp.org_id IS DISTINCT FROM p_org_id THEN
    RAISE EXCEPTION 'opportunity belongs to a different organization';
  END IF;
  IF v_opp.archived_at IS NOT NULL THEN RAISE EXCEPTION 'opportunity is archived'; END IF;
  -- Exact replay: the same key always returns its original record.
  SELECT l.id, l.opportunity_id, l.archived_at INTO v_existing FROM public.crm_leads l
    WHERE l.org_id = p_org_id AND l.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.opportunity_id IS DISTINCT FROM p_opportunity_id THEN
      RAISE EXCEPTION 'idempotency key already used for a different opportunity';
    END IF;
    RETURN jsonb_build_object('lead_id', v_existing.id, 'created', false,
      'archived', v_existing.archived_at IS NOT NULL);
  END IF;
  IF v_opp.status NOT IN ('saved','pursuing') THEN
    RAISE EXCEPTION 'opportunity already converted or closed';
  END IF;
  -- One active lead per opportunity (partial unique index backs this up).
  SELECT l.id INTO v_lead_id FROM public.crm_leads l
    WHERE l.opportunity_id = p_opportunity_id AND l.archived_at IS NULL LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    RETURN jsonb_build_object('lead_id', v_lead_id, 'created', false, 'archived', false);
  END IF;
  IF p_owner_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.members m WHERE m.user_id = p_owner_id AND m.org_id = p_org_id) THEN
    RAISE EXCEPTION 'assignee is not a member of this organization';
  END IF;
  IF p_contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contacts c WHERE c.id = p_contact_id AND c.org_id = p_org_id AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION 'contact not found in this organization';
  END IF;
  INSERT INTO public.crm_leads (org_id, contact_id, opportunity_id, stage, owner_id, source, idempotency_key)
    VALUES (p_org_id, p_contact_id, p_opportunity_id, 'new', p_owner_id, 'opportunity', p_idempotency_key)
    RETURNING id INTO v_lead_id;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body)
    VALUES (p_org_id, v_lead_id, 'note', 'Converted from opportunity ' || p_opportunity_id::text);
  UPDATE public.opportunities SET status = 'converted', updated_at = now() WHERE id = p_opportunity_id;
  RETURN jsonb_build_object('lead_id', v_lead_id, 'created', true, 'archived', false);
EXCEPTION WHEN unique_violation THEN
  -- A concurrent twin committed first: return its row, or fail loudly on a
  -- parent mismatch. This is the backstop; the lock ordering above is primary.
  SELECT l.id, l.opportunity_id, l.archived_at INTO v_existing FROM public.crm_leads l
    WHERE l.org_id = p_org_id AND l.idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN RAISE; END IF;
  IF v_existing.opportunity_id IS DISTINCT FROM p_opportunity_id THEN
    RAISE EXCEPTION 'idempotency key already used for a different opportunity';
  END IF;
  RETURN jsonb_build_object('lead_id', v_existing.id, 'created', false,
    'archived', v_existing.archived_at IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION public.crm_convert_lead_to_project(
  p_org_id uuid, p_lead_id uuid, p_idempotency_key text,
  p_confirm_repeat boolean DEFAULT false,
  p_est_kwp numeric DEFAULT NULL, p_est_value_inr numeric DEFAULT NULL,
  p_expected_close_on date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_lead RECORD; v_existing RECORD; v_project_id uuid; v_siblings int;
BEGIN
  IF p_org_id IS NULL OR p_lead_id IS NULL THEN
    RAISE EXCEPTION 'org and lead are required';
  END IF;
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'a non-empty idempotency key is required';
  END IF;
  IF p_est_kwp IS NOT NULL AND p_est_kwp <= 0 THEN RAISE EXCEPTION 'estimate must be positive'; END IF;
  IF p_est_value_inr IS NOT NULL AND p_est_value_inr < 0 THEN RAISE EXCEPTION 'estimate must be non-negative'; END IF;
  SELECT l.id, l.org_id, l.opportunity_id, l.archived_at INTO v_lead
    FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lead not found'; END IF;
  IF v_lead.org_id IS DISTINCT FROM p_org_id THEN
    RAISE EXCEPTION 'lead belongs to a different organization';
  END IF;
  IF v_lead.archived_at IS NOT NULL THEN RAISE EXCEPTION 'lead is archived'; END IF;
  -- Exact replay: the same key always returns its original project.
  SELECT p.id, p.lead_id, p.archived_at INTO v_existing FROM public.projects p
    WHERE p.org_id = p_org_id AND p.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.lead_id IS DISTINCT FROM p_lead_id THEN
      RAISE EXCEPTION 'idempotency key already used for a different lead';
    END IF;
    RETURN jsonb_build_object('project_id', v_existing.id, 'created', false,
      'archived', v_existing.archived_at IS NOT NULL, 'active_sibling_count', 0);
  END IF;
  -- Repeat business needs an explicit confirmation flag: concurrent
  -- unconfirmed calls cannot slip past a UI dialog because the check and
  -- the insert share this transaction under the lead row lock.
  SELECT count(*) INTO v_siblings FROM public.projects p
    WHERE p.lead_id = p_lead_id AND p.archived_at IS NULL;
  IF v_siblings > 0 AND NOT coalesce(p_confirm_repeat, false) THEN
    RAISE EXCEPTION 'repeat_confirmation_required: lead already has an active project';
  END IF;
  INSERT INTO public.projects (org_id, opportunity_id, lead_id, status, est_kwp, est_value_inr, idempotency_key)
    VALUES (p_org_id, v_lead.opportunity_id, p_lead_id, 'confirmed', p_est_kwp, p_est_value_inr, p_idempotency_key)
    RETURNING id INTO v_project_id;
  UPDATE public.crm_leads SET stage = 'won', expected_close_on = coalesce(p_expected_close_on, expected_close_on),
    updated_at = now() WHERE id = p_lead_id;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body)
    VALUES (p_org_id, p_lead_id, 'stage_change', 'Marked won â€” project created');
  RETURN jsonb_build_object('project_id', v_project_id, 'created', true,
    'archived', false, 'active_sibling_count', v_siblings);
EXCEPTION WHEN unique_violation THEN
  SELECT p.id, p.lead_id, p.archived_at INTO v_existing FROM public.projects p
    WHERE p.org_id = p_org_id AND p.idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN RAISE; END IF;
  IF v_existing.lead_id IS DISTINCT FROM p_lead_id THEN
    RAISE EXCEPTION 'idempotency key already used for a different lead';
  END IF;
  RETURN jsonb_build_object('project_id', v_existing.id, 'created', false,
    'archived', v_existing.archived_at IS NOT NULL, 'active_sibling_count', 0);
END $$;

CREATE OR REPLACE FUNCTION public.crm_merge_contacts(
  p_org_id uuid, p_survivor uuid, p_duplicate uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_moved int;
BEGIN
  IF p_org_id IS NULL OR p_survivor IS NULL OR p_duplicate IS NULL THEN
    RAISE EXCEPTION 'org, surviving and duplicate contacts are required';
  END IF;
  IF p_survivor = p_duplicate THEN RAISE EXCEPTION 'cannot merge a contact into itself'; END IF;
  PERFORM 1 FROM public.contacts c WHERE c.id = p_survivor AND c.org_id = p_org_id AND c.archived_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'surviving contact not found in this organization'; END IF;
  PERFORM 1 FROM public.contacts c WHERE c.id = p_duplicate AND c.org_id = p_org_id AND c.archived_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duplicate contact not found in this organization'; END IF;
  WITH moved AS (
    UPDATE public.crm_leads SET contact_id = p_survivor, updated_at = now()
      WHERE contact_id = p_duplicate AND org_id = p_org_id
    RETURNING id
  )
  INSERT INTO public.crm_activities (org_id, lead_id, type, body)
    SELECT p_org_id, moved.id, 'note', 'Contact merged into another record; history preserved'
    FROM moved;
  GET DIAGNOSTICS v_moved = ROW_COUNT;
  UPDATE public.contacts SET archived_at = now(), updated_at = now() WHERE id = p_duplicate;
  RETURN jsonb_build_object('merged_leads', v_moved);
END $$;
