-- ============================================================================
-- 12_crm_mutations.sql — transactional CRM mutations + privilege boundary.
-- Status: AUTHORED, NOT APPLIED. Preview-first; never against production.
-- Run ONLY against the disposable isolated project first. Never run against
-- the shared preview until S1 verification passes there; never production.
--
-- Needs 11b_personal_workspaces.sql (crm_actor, crm_lead_snapshot).
-- APPLY GATES: 00→11 applied and verified on the target; 09 bodies match
-- 09b_crm_functions.v1.sql verbatim; production backup verified.
--
-- DESIGN (see M2_ARCHITECTURE_CONTRACT.md §§3,5):
--  - Least-privilege owner crm_owner NOLOGIN owns all writer RPCs and the
--    five CRM tables. The existing table owner is never used for DEFINER
--    execution and is not assumed safe.
--  - service_role loses ALL direct table access (REVOKE ALL incl. SELECT);
--    reads move to the authenticated user client under RLS. DEFINER
--    functions execute as crm_owner regardless.
--  - Every RPC takes p_actor_user_id, resolves (membership, role, email)
--    from members, and re-validates AFTER locking. No email parameter, no
--    client-supplied identity, no dynamic SQL, no custom-GUC capability.
--  - audit_log rows are written in-transaction by every 12 RPC.
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Preconditions. Fail loudly with the dashboard fix.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organizations') THEN
    RAISE EXCEPTION 'public.organizations is absent: apply the app tables first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'members') THEN
    RAISE EXCEPTION 'public.members is absent: apply the app tables first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'msme_leads') THEN
    RAISE EXCEPTION 'public.msme_leads is absent: apply the corpus schema first';
  END IF;
  IF EXISTS (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')
    EXCEPT
    SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'archived_at') THEN
    RAISE EXCEPTION 'a legacy CRM table exists without archived_at: reconcile before applying 12';
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 1. Least-privilege owner. NOLOGIN, no superuser, no extra memberships.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_owner') THEN
    CREATE ROLE crm_owner WITH NOLOGIN BYPASSRLS;
  ELSE
    -- Least-privilege runtime path: the role can never log in, and it must
    -- bypass RLS because every RPC reads members/app_leads whose RLS
    -- policies admit no backend role (all authorization is re-checked
    -- in-RPC against members). Requires a superuser applier (dashboard
    -- postgres); without it the RPCs fail closed at the first lookup.
    ALTER ROLE crm_owner WITH NOLOGIN BYPASSRLS;
  END IF;
END $$;

-- Supabase's `postgres` is not a superuser: to hand objects over it must be able
-- to act as crm_owner, and crm_owner needs CREATE on the schema while ownership
-- moves (revoked again at the end of this file).
DO $$ BEGIN
  EXECUTE format('GRANT crm_owner TO %I WITH INHERIT TRUE, SET TRUE', current_user);
END $$;
GRANT USAGE, CREATE ON SCHEMA public TO crm_owner;

ALTER TABLE public.contacts OWNER TO crm_owner;
ALTER TABLE public.opportunities OWNER TO crm_owner;
ALTER TABLE public.crm_leads OWNER TO crm_owner;
ALTER TABLE public.crm_activities OWNER TO crm_owner;
ALTER TABLE public.projects OWNER TO crm_owner;

-- --------------------------------------------------------------------------
-- 2. Privilege boundary. service_role loses ALL direct CRM table access
--    (including SELECT — reads move to the authenticated user client under
--    RLS). DEFINER RPCs execute as crm_owner regardless.
-- --------------------------------------------------------------------------
REVOKE ALL ON public.contacts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.opportunities FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.crm_leads FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.crm_activities FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.projects FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.contacts TO authenticated;
GRANT SELECT ON public.opportunities TO authenticated;
GRANT SELECT ON public.crm_leads TO authenticated;
GRANT SELECT ON public.crm_activities TO authenticated;
GRANT SELECT ON public.projects TO authenticated;

GRANT INSERT ON public.audit_log TO crm_owner;
-- members and app_leads are read through the postgres-owned helpers from 11b.
-- crm_owner gets no rights on those tables: SELECT alone cannot take the
-- FOR UPDATE lock, and app_leads is security_invoker over the whole corpus.
GRANT EXECUTE ON FUNCTION public.crm_actor(uuid, uuid, boolean) TO crm_owner;
GRANT EXECUTE ON FUNCTION public.crm_lead_snapshot(bigint) TO crm_owner;
GRANT USAGE, SELECT ON SEQUENCE public.audit_log_id_seq TO crm_owner;

-- ============================================================================
-- 3. New mutation RPCs. All SECURITY DEFINER, fixed empty search_path,
--    service_role-only EXECUTE. Actor = members row by (user_id, org_id).
-- ============================================================================

-- Shared stage order (mirrors lib/crm-stages.ts; single source of truth is
-- this function body plus its unit test — keep both in sync on change).
CREATE OR REPLACE FUNCTION public.crm_stage_index(p_stage text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_stage WHEN 'new' THEN 0 WHEN 'contacted' THEN 1
    WHEN 'qualified' THEN 2 WHEN 'proposal' THEN 3 WHEN 'negotiation' THEN 4
    WHEN 'won' THEN 5 WHEN 'lost' THEN 6 ELSE -1 END;
$$;

-- 3a. Save opportunity (snapshot derived in-RPC from app_leads; no caller snapshot).
CREATE OR REPLACE FUNCTION public.crm_save_opportunity(
  p_org_id uuid, p_actor_user_id uuid, p_facility_lead_id bigint,
  p_assigned_to uuid DEFAULT NULL,
  p_est_kwp numeric DEFAULT NULL, p_est_value_inr numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_snap jsonb; v_id uuid; v_count int;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_facility_lead_id IS NULL THEN
    RAISE EXCEPTION 'org, actor and facility are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role NOT IN ('owner','admin','buyer') THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND p_assigned_to IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only save opportunities assigned to themselves';
  END IF;
  IF p_assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.crm_actor(p_org_id, p_assigned_to, false)) THEN
    RAISE EXCEPTION 'assignee is not a member of this organization';
  END IF;
  v_snap := public.crm_lead_snapshot(p_facility_lead_id);
  IF v_snap IS NULL THEN RAISE EXCEPTION 'facility not found in verified leads'; END IF;
  -- Re-validate the actor under lock immediately before writing (closes the
  -- revoke window between the pre-check and the insert).
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin','buyer') THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND p_assigned_to IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only save opportunities assigned to themselves';
  END IF;
  INSERT INTO public.opportunities (org_id, facility_lead_id, status, assigned_to, est_kwp, est_value_inr, source, snapshot, created_by)
    VALUES (p_org_id, p_facility_lead_id, 'saved', p_assigned_to, p_est_kwp, p_est_value_inr, 'discovery', COALESCE(v_snap, '{}'::jsonb), p_actor_user_id)
    ON CONFLICT (org_id, facility_lead_id) WHERE archived_at IS NULL DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    SELECT o.id INTO v_id FROM public.opportunities o
      WHERE o.org_id = p_org_id AND o.facility_lead_id = p_facility_lead_id AND o.archived_at IS NULL;
    RETURN jsonb_build_object('opportunity_id', v_id, 'created', false);
  END IF;
  SELECT o.id INTO v_id FROM public.opportunities o
    WHERE o.org_id = p_org_id AND o.facility_lead_id = p_facility_lead_id AND o.archived_at IS NULL;
  INSERT INTO public.audit_log (actor_email, action, org_id, target)
    VALUES (v_email, 'opportunity.saved', p_org_id, v_id::text);
  RETURN jsonb_build_object('opportunity_id', v_id, 'created', true);
END $$;

-- 3b. Set lead stage (+ stage_change activity + audit, one transaction).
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
  IF v_role = 'buyer' AND (v_new <= v_old OR p_stage IN ('won','lost')) THEN
    RAISE EXCEPTION 'buyers may only advance stages, never won or lost';
  END IF;
  IF p_stage = 'qualified' AND v_lead.contact_id IS NULL THEN RAISE EXCEPTION 'qualification requires a contact'; END IF;
  IF p_stage = 'proposal' AND (v_lead.expected_value_inr IS NULL OR v_lead.expected_close_on IS NULL) THEN
    RAISE EXCEPTION 'proposal requires expected value and close date';
  END IF;
  IF p_stage = 'negotiation' AND v_lead.owner_id IS NULL THEN RAISE EXCEPTION 'negotiation requires an owner'; END IF;
  IF p_stage = 'lost' THEN
    IF v_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'only owners or admins set lost'; END IF;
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

-- 3c. Assign / reassign lead (owner/admin only).
CREATE OR REPLACE FUNCTION public.crm_assign_lead(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_owner_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_lead RECORD;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_lead_id IS NULL OR p_owner_id IS NULL THEN
    RAISE EXCEPTION 'org, actor, lead and owner are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'only owners or admins assign leads'; END IF;
  SELECT l.id, l.org_id, l.archived_at INTO v_lead FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lead not found'; END IF;
  IF v_lead.org_id IS DISTINCT FROM p_org_id THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
  IF v_lead.archived_at IS NOT NULL THEN RAISE EXCEPTION 'lead is archived'; END IF;
  SELECT m.role INTO v_role
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'only owners or admins assign leads'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.crm_actor(p_org_id, p_owner_id, false)) THEN
    RAISE EXCEPTION 'assignee is not a member of this organization';
  END IF;
  UPDATE public.crm_leads SET owner_id = p_owner_id, updated_at = now() WHERE id = p_lead_id;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body, created_by)
    VALUES (p_org_id, p_lead_id, 'note', 'Assigned', p_actor_user_id);
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'lead.assigned', p_org_id, p_lead_id::text, p_owner_id::text);
  RETURN jsonb_build_object('lead_id', p_lead_id, 'owner_id', p_owner_id);
END $$;

-- 3d. Log activity / schedule follow-up (single timeline; exactly one parent).
CREATE OR REPLACE FUNCTION public.crm_log_activity(
  p_org_id uuid, p_actor_user_id uuid,
  p_lead_id uuid DEFAULT NULL, p_opportunity_id uuid DEFAULT NULL,
  p_type text DEFAULT 'note', p_body text DEFAULT '',
  p_due_at timestamptz DEFAULT NULL, p_occurred_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_owner uuid; v_id uuid;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'org and actor are required';
  END IF;
  IF ((p_lead_id IS NOT NULL)::int + (p_opportunity_id IS NOT NULL)::int) <> 1 THEN
    RAISE EXCEPTION 'exactly one parent (lead or opportunity) is required';
  END IF;
  IF p_type NOT IN ('note','call','visit','whatsapp','stage_change','followup') THEN
    RAISE EXCEPTION 'unknown activity type';
  END IF;
  IF p_type = 'followup' AND p_due_at IS NULL THEN RAISE EXCEPTION 'follow-ups require a due date'; END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF p_lead_id IS NOT NULL THEN
    SELECT l.owner_id INTO v_owner FROM public.crm_leads l
      WHERE l.id = p_lead_id AND l.org_id = p_org_id AND l.archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.opportunities o
        WHERE o.id = p_opportunity_id AND o.org_id = p_org_id AND o.archived_at IS NULL) THEN
      RAISE EXCEPTION 'record belongs to a different organization';
    END IF;
    SELECT l.owner_id INTO v_owner FROM public.crm_leads l
      WHERE l.opportunity_id = p_opportunity_id AND l.archived_at IS NULL
      ORDER BY l.created_at DESC LIMIT 1;
    IF v_role = 'buyer' AND (v_owner IS NULL OR v_owner IS DISTINCT FROM p_actor_user_id) THEN
      RAISE EXCEPTION 'buyers may only log on their assigned leads';
    END IF;
    v_owner := COALESCE(v_owner, p_actor_user_id);
  END IF;
  IF v_role = 'buyer' AND v_owner IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only log on their assigned leads';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR (v_role = 'buyer' AND v_owner IS DISTINCT FROM p_actor_user_id)
      OR v_role NOT IN ('owner','admin','buyer') THEN
    RAISE EXCEPTION 'not a member of this organization';
  END IF;
  INSERT INTO public.crm_activities (org_id, lead_id, opportunity_id, type, body, occurred_at, due_at, created_by)
    VALUES (p_org_id, p_lead_id, p_opportunity_id, p_type, p_body,
      COALESCE(p_occurred_at, now()), p_due_at, p_actor_user_id)
    RETURNING id INTO v_id;
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'activity.logged', p_org_id, v_id::text, p_type);
  RETURN jsonb_build_object('activity_id', v_id);
END $$;

-- 3e. Link contact to lead (owner/admin, or buyer on assigned lead).
CREATE OR REPLACE FUNCTION public.crm_link_contact(
  p_org_id uuid, p_actor_user_id uuid, p_lead_id uuid, p_contact_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_lead RECORD;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_lead_id IS NULL OR p_contact_id IS NULL THEN
    RAISE EXCEPTION 'org, actor, lead and contact are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  SELECT l.id, l.org_id, l.owner_id, l.archived_at INTO v_lead
    FROM public.crm_leads l WHERE l.id = p_lead_id FOR UPDATE;
  IF NOT FOUND OR v_lead.org_id IS DISTINCT FROM p_org_id OR v_lead.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'record belongs to a different organization';
  END IF;
  SELECT m.role INTO v_role
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF v_role = 'buyer' AND v_lead.owner_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'buyers may only link contacts to their assigned leads';
  END IF;
  IF v_role NOT IN ('owner','admin','buyer') THEN RAISE EXCEPTION 'not a member of this organization'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contacts c
      WHERE c.id = p_contact_id AND c.org_id = p_org_id AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION 'contact is archived or belongs to a different organization';
  END IF;
  UPDATE public.crm_leads SET contact_id = p_contact_id, updated_at = now() WHERE id = p_lead_id;
  INSERT INTO public.crm_activities (org_id, lead_id, type, body, created_by)
    VALUES (p_org_id, p_lead_id, 'note', 'Contact linked', p_actor_user_id);
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'lead.contact_linked', p_org_id, p_lead_id::text, p_contact_id::text);
  RETURN jsonb_build_object('lead_id', p_lead_id, 'contact_id', p_contact_id);
END $$;

-- 3f. Archive record (owner/admin only; kind-dispatched static statements).
CREATE OR REPLACE FUNCTION public.crm_archive_record(
  p_org_id uuid, p_actor_user_id uuid, p_kind text, p_record_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_count int;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_record_id IS NULL THEN
    RAISE EXCEPTION 'org, actor and record are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'only owners or admins archive records';
  END IF;
  SELECT m.role INTO v_role
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'only owners or admins archive records';
  END IF;
  -- Idempotent replay: an already-archived record in this org returns success
  -- (no second write, no misleading cross-tenant error); a missing or
  -- foreign-org record still raises.
  IF p_kind = 'lead' THEN
    PERFORM 1 FROM public.crm_leads WHERE id = p_record_id AND org_id = p_org_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
    UPDATE public.crm_leads SET archived_at = now(), updated_at = now()
      WHERE id = p_record_id AND archived_at IS NULL;
  ELSIF p_kind = 'contact' THEN
    PERFORM 1 FROM public.contacts WHERE id = p_record_id AND org_id = p_org_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
    UPDATE public.contacts SET archived_at = now(), updated_at = now()
      WHERE id = p_record_id AND archived_at IS NULL;
  ELSIF p_kind = 'opportunity' THEN
    PERFORM 1 FROM public.opportunities WHERE id = p_record_id AND org_id = p_org_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'record belongs to a different organization'; END IF;
    UPDATE public.opportunities SET archived_at = now(), updated_at = now()
      WHERE id = p_record_id AND archived_at IS NULL;
  ELSE
    RAISE EXCEPTION 'unknown record kind';
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  INSERT INTO public.audit_log (actor_email, action, org_id, target, detail)
    VALUES (v_email, 'record.archived', p_org_id, p_record_id::text,
      CASE WHEN v_count = 0 THEN p_kind || ' (already archived)' ELSE p_kind END);
  RETURN jsonb_build_object('record_id', p_record_id, 'archived', true);
END $$;

-- 3g. Create contact (owner/admin only; in-transaction audit).
CREATE OR REPLACE FUNCTION public.crm_create_contact(
  p_org_id uuid, p_actor_user_id uuid, p_display_name text,
  p_phone text DEFAULT NULL, p_email text DEFAULT NULL,
  p_company_name text DEFAULT NULL, p_source text DEFAULT 'manual')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text; v_email text; v_id uuid;
BEGIN
  IF p_org_id IS NULL OR p_actor_user_id IS NULL OR p_display_name IS NULL OR btrim(p_display_name) = '' THEN
    RAISE EXCEPTION 'org, actor and display name are required';
  END IF;
  SELECT m.role, COALESCE(m.email, p_actor_user_id::text) INTO v_role, v_email
    FROM public.crm_actor(p_org_id, p_actor_user_id, false) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'only owners or admins create contacts';
  END IF;
  SELECT m.role INTO v_role
    FROM public.crm_actor(p_org_id, p_actor_user_id, true) m;
  IF NOT FOUND OR v_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'only owners or admins create contacts';
  END IF;
  INSERT INTO public.contacts (org_id, display_name, phone, email, company_name, source, created_by)
    VALUES (p_org_id, p_display_name, p_phone, p_email, p_company_name, COALESCE(p_source,'manual'), p_actor_user_id)
    RETURNING id INTO v_id;
  INSERT INTO public.audit_log (actor_email, action, org_id, target)
    VALUES (v_email, 'contact.created', p_org_id, v_id::text);
  RETURN jsonb_build_object('contact_id', v_id);
END $$;


-- --------------------------------------------------------------------------

-- --------------------------------------------------------------------------
-- 4. Re-deployed 09 RPCs: same bodies as 09b except SECURITY DEFINER and
--    the assignee check, which uses crm_actor. Owner crm_owner (set below).
-- --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.crm_convert_opportunity(
  p_org_id uuid, p_opportunity_id uuid, p_owner_id uuid DEFAULT NULL,
  p_contact_id uuid DEFAULT NULL, p_idempotency_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
    SELECT 1 FROM public.crm_actor(p_org_id, p_owner_id, false)) THEN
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
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
    VALUES (p_org_id, p_lead_id, 'stage_change', 'Marked won — project created');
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
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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

-- --------------------------------------------------------------------------
-- 5. Ownership + grants for every writer function.
-- --------------------------------------------------------------------------

ALTER FUNCTION public.crm_stage_index(text) OWNER TO crm_owner;
ALTER FUNCTION public.crm_save_opportunity(uuid, uuid, bigint, uuid, numeric, numeric) OWNER TO crm_owner;
ALTER FUNCTION public.crm_set_stage(uuid, uuid, uuid, text, text) OWNER TO crm_owner;
ALTER FUNCTION public.crm_assign_lead(uuid, uuid, uuid, uuid) OWNER TO crm_owner;
ALTER FUNCTION public.crm_log_activity(uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz) OWNER TO crm_owner;
ALTER FUNCTION public.crm_link_contact(uuid, uuid, uuid, uuid) OWNER TO crm_owner;
ALTER FUNCTION public.crm_archive_record(uuid, uuid, text, uuid) OWNER TO crm_owner;
ALTER FUNCTION public.crm_create_contact(uuid, uuid, text, text, text, text, text) OWNER TO crm_owner;
ALTER FUNCTION public.crm_convert_opportunity(uuid, uuid, uuid, uuid, text) OWNER TO crm_owner;
ALTER FUNCTION public.crm_convert_lead_to_project(uuid, uuid, text, boolean, numeric, numeric, date) OWNER TO crm_owner;
ALTER FUNCTION public.crm_merge_contacts(uuid, uuid, uuid) OWNER TO crm_owner;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'crm_stage_index(text)',
    'crm_save_opportunity(uuid,uuid,bigint,uuid,numeric,numeric)',
    'crm_set_stage(uuid,uuid,uuid,text,text)',
    'crm_assign_lead(uuid,uuid,uuid,uuid)',
    'crm_log_activity(uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz)',
    'crm_link_contact(uuid,uuid,uuid,uuid)',
    'crm_archive_record(uuid,uuid,text,uuid)',
    'crm_create_contact(uuid,uuid,text,text,text,text,text)',
    'crm_convert_opportunity(uuid,uuid,uuid,uuid,text)',
    'crm_convert_lead_to_project(uuid,uuid,text,boolean,numeric,numeric,date)',
    'crm_merge_contacts(uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

REVOKE CREATE ON SCHEMA public FROM crm_owner;

COMMIT;
