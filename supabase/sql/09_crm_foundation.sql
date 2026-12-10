-- ============================================================================
-- 09_crm_foundation.sql — Phase 2 CRM + opportunity foundation (M1/M9)
-- Status: AUTHORED, NOT APPLIED. Preview-first; see apply gates below.
-- Run ONLY against preview ref sdqviulivyswrasldkgs. Never against production.
--
-- APPLY GATES (all must pass before running, including reruns after failure):
--  1. Target verified as the Preview project (independent check).
--  2. Migration 08 applied and verified on that target.
--  3. Production backup verified. Never run against production.
--
-- DESIGN (see M1 sign-off; proposed objects only, no corpus changes):
--  Tenant-owned CRM records (contacts, opportunities, crm_leads,
--  crm_activities, projects) with org_id on every row. The shared solar
--  intelligence corpus is NEVER modified here — facility_lead_id is a
--  read-only reference with ON DELETE RESTRICT.
--  No application hard-delete exists for commercial rows: removal means
--  archived_at (owner/admin action), enforced by partial unique indexes
--  that ignore archived rows. ON DELETE RESTRICT on org links makes
--  accidental tenant wipe structurally impossible.
--  All RPCs are SECURITY INVOKER (default), SET search_path = '', and
--  granted to service_role ONLY (03_pipeline.sql precedent). They take an
--  explicit p_org_id validated against the parent rows inside the
--  transaction; service callers carry no JWT user, so auth.uid() is never
--  consulted. Server Actions authorize via requireOrgRole BEFORE calling.
--
-- ATOMICITY: the whole file runs in one transaction. Any failure rolls
-- back everything. Reruns are safe (IF NOT EXISTS / DROP-then-ADD /
-- CREATE OR REPLACE). Schema evolution belongs in NEW migrations.
-- App convention: every direct (non-RPC) write sets updated_at = now().
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Mandatory preconditions. Fail loudly with the exact dashboard fix.
--    Never silently omit a foreign key or weaken a constraint.
--    Existence is checked first via information_schema (which never throws);
--    only then do the regclass casts below run, so a missing table always
--    produces the named error here instead of a bare invalid-relation error.
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organizations') THEN
    RAISE EXCEPTION 'public.organizations is absent: restore or version the dashboard app tables before applying 09';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'members') THEN
    RAISE EXCEPTION 'public.members is absent: restore or version the dashboard app tables before applying 09';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'msme_leads') THEN
    RAISE EXCEPTION 'public.msme_leads is absent: the shared intelligence schema is missing; reconcile before applying 09';
  END IF;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.organizations'::regclass
      AND i.indisunique AND i.indpred IS NULL AND i.indnatts = 1
      AND EXISTS (SELECT 1 FROM pg_attribute a
                  WHERE a.attrelid = i.indrelid AND a.attname = 'id'
                    AND a.attnum = i.indkey[0])
  ) THEN
    RAISE EXCEPTION 'public.organizations.id has no unique constraint or primary key: add it in the dashboard (or via approved SQL) before applying 09';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid = 'public.msme_leads'::regclass AND a.attname = 'lead_id'
      AND a.atttypid = 'bigint'::regtype
  ) THEN
    RAISE EXCEPTION 'public.msme_leads.lead_id is not bigint: reconcile the dashboard schema before applying 09';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.msme_leads'::regclass
      AND i.indisunique AND i.indpred IS NULL AND i.indnatts = 1
      AND EXISTS (SELECT 1 FROM pg_attribute a
                  WHERE a.attrelid = i.indrelid AND a.attname = 'lead_id'
                    AND a.attnum = i.indkey[0])
  ) THEN
    RAISE EXCEPTION 'public.msme_leads.lead_id is not uniquely constrained: reconcile before applying 09';
  END IF;
  IF EXISTS (
    SELECT user_id FROM public.members GROUP BY user_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate members.user_id rows exist: deduplicate before applying 09';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.members'::regclass
      AND i.indisunique AND i.indpred IS NULL AND i.indnatts = 1
      AND EXISTS (SELECT 1 FROM pg_attribute a
                  WHERE a.attrelid = i.indrelid AND a.attname = 'user_id'
                    AND a.attnum = i.indkey[0])
  ) THEN
    RAISE EXCEPTION 'members.user_id uniqueness (migration 08) is missing: apply and verify 08 first';
  END IF;
END $$;

-- Incompatible-definition guard: a pre-existing table without the M9
-- signature column (archived_at) is NOT silently adopted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')) THEN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('contacts','opportunities','crm_leads','crm_activities','projects')
               EXCEPT
               SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'archived_at') THEN
      RAISE EXCEPTION 'a legacy CRM table exists without M9 shape (archived_at): reconcile before applying 09';
    END IF;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 1. contacts — org-owned people and companies. Phone/email kept raw for
--    display; normalized generated columns drive advisory duplicate matching
--    only. Shared phone numbers are legitimate: NO uniqueness on contact
--    identity. Merging is human-confirmed via crm_merge_contacts.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  display_name text NOT NULL,
  phone       text,
  email       text,
  company_name text,
  source      text NOT NULL DEFAULT 'manual',
  source_ref  text,
  consent_at  timestamptz,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  phone_norm  text GENERATED ALWAYS AS (
    NULLIF(regexp_replace(
      CASE
        WHEN regexp_replace(coalesce(phone, ''), '\D', '', 'g') ~ '^91[0-9]{10}$'
          THEN substring(regexp_replace(coalesce(phone, ''), '\D', '', 'g') from 3)
        WHEN regexp_replace(coalesce(phone, ''), '\D', '', 'g') ~ '^0[0-9]{10}$'
          THEN substring(regexp_replace(coalesce(phone, ''), '\D', '', 'g') from 2)
        ELSE regexp_replace(coalesce(phone, ''), '\D', '', 'g')
      END, '')) STORED,
  email_norm  text GENERATED ALWAYS AS (
    NULLIF(lower(btrim(coalesce(email, ''))), '')) STORED,
  CONSTRAINT contacts_channel_check CHECK (phone IS NOT NULL OR email IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS contacts_org_idx ON public.contacts (org_id);
CREATE INDEX IF NOT EXISTS contacts_org_phone_idx ON public.contacts (org_id, phone_norm);

-- --------------------------------------------------------------------------
-- 2. opportunities — org-owned saved facilities. facility_lead_id is a
--    READ-ONLY reference: RESTRICT blocks any delete that would touch the
--    shared corpus from the tenant side.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  facility_lead_id    bigint NOT NULL REFERENCES public.msme_leads(lead_id) ON DELETE RESTRICT,
  status              text NOT NULL DEFAULT 'saved',
  assigned_to         uuid,
  est_kwp             numeric,
  est_value_inr       numeric,
  expected_decision_on date,
  source              text NOT NULL DEFAULT 'discovery',
  snapshot            jsonb NOT NULL DEFAULT '{}'::jsonb,
  snapshot_at         timestamptz NOT NULL DEFAULT now(),
  next_follow_up_at   timestamptz,
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  archived_at         timestamptz,
  CONSTRAINT opportunities_status_check CHECK (status IN ('saved','pursuing','converted','parked','dropped')),
  CONSTRAINT opportunities_est_kwp_check CHECK (est_kwp IS NULL OR est_kwp > 0),
  CONSTRAINT opportunities_est_value_check CHECK (est_value_inr IS NULL OR est_value_inr >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS opportunities_org_facility_unique
  ON public.opportunities (org_id, facility_lead_id) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS opportunities_org_status_idx ON public.opportunities (org_id, status);
CREATE INDEX IF NOT EXISTS opportunities_org_followup_idx ON public.opportunities (org_id, next_follow_up_at);
CREATE INDEX IF NOT EXISTS opportunities_facility_idx ON public.opportunities (facility_lead_id);

-- --------------------------------------------------------------------------
-- 3. crm_leads — the sales relationship and the pipeline object. One active
--    lead per opportunity (repeat business happens lead -> projects, see §5).
--    `won` is reachable ONLY through crm_convert_lead_to_project.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_leads (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  contact_id       uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  opportunity_id   uuid REFERENCES public.opportunities(id) ON DELETE SET NULL,
  stage            text NOT NULL DEFAULT 'new',
  lost_reason      text,
  owner_id         uuid,
  next_follow_up_at timestamptz,
  expected_value_inr numeric,
  expected_close_on date,
  source           text NOT NULL DEFAULT 'manual',
  idempotency_key  text,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz,
  CONSTRAINT crm_leads_stage_check CHECK (stage IN ('new','contacted','qualified','proposal','negotiation','won','lost')),
  CONSTRAINT crm_leads_expected_value_check CHECK (expected_value_inr IS NULL OR expected_value_inr >= 0)
);
-- Repeat-business guard lives on projects (idempotency keys), not here:
-- exactly one ACTIVE lead per opportunity; archived leads never block.
CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_one_active_per_opp
  ON public.crm_leads (opportunity_id) WHERE opportunity_id IS NOT NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_org_key_unique
  ON public.crm_leads (org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_leads_org_stage_idx ON public.crm_leads (org_id, stage);
CREATE INDEX IF NOT EXISTS crm_leads_org_owner_idx ON public.crm_leads (org_id, owner_id);
CREATE INDEX IF NOT EXISTS crm_leads_org_followup_idx ON public.crm_leads (org_id, next_follow_up_at)
  WHERE archived_at IS NULL AND next_follow_up_at IS NOT NULL;

-- --------------------------------------------------------------------------
-- 4. crm_activities — the single timeline for notes, calls, visits,
--    WhatsApp messages, stage changes and follow-ups. Exactly one parent.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_activities (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  lead_id       uuid REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES public.opportunities(id) ON DELETE CASCADE,
  type          text NOT NULL,
  body          text NOT NULL DEFAULT '',
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  due_at        timestamptz,
  done_at       timestamptz,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_activities_single_parent_check CHECK (
    ((lead_id IS NOT NULL)::int + (opportunity_id IS NOT NULL)::int) = 1
  ),
  CONSTRAINT crm_activities_type_check CHECK (type IN ('note','call','visit','whatsapp','stage_change','followup'))
);
CREATE INDEX IF NOT EXISTS crm_activities_org_lead_time_idx
  ON public.crm_activities (org_id, lead_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS crm_activities_org_opp_time_idx
  ON public.crm_activities (org_id, opportunity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS crm_activities_due_open_idx
  ON public.crm_activities (org_id, due_at) WHERE done_at IS NULL AND due_at IS NOT NULL;

-- --------------------------------------------------------------------------
-- 5. projects — confirmed installations. Future-compatible: no project UI in
--    M2, but the table must exist so conversions have a referential home.
--    RESTRICT on both links: confirmed work is never cascade-deleted and a
--    project never loses its provenance silently.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  opportunity_id   uuid REFERENCES public.opportunities(id) ON DELETE RESTRICT,
  lead_id          uuid REFERENCES public.crm_leads(id) ON DELETE RESTRICT,
  status           text NOT NULL DEFAULT 'confirmed',
  est_kwp          numeric,
  confirmed_kwp    numeric,
  est_value_inr    numeric,
  confirmed_value_inr numeric,
  idempotency_key  text,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz,
  CONSTRAINT projects_provenance_check CHECK (opportunity_id IS NOT NULL OR lead_id IS NOT NULL),
  CONSTRAINT projects_status_check CHECK (status IN ('confirmed','active','on_hold','completed','cancelled')),
  CONSTRAINT projects_est_kwp_check CHECK (est_kwp IS NULL OR est_kwp > 0),
  CONSTRAINT projects_confirmed_kwp_check CHECK (confirmed_kwp IS NULL OR confirmed_kwp > 0),
  CONSTRAINT projects_est_value_check CHECK (est_value_inr IS NULL OR est_value_inr >= 0),
  CONSTRAINT projects_confirmed_value_check CHECK (confirmed_value_inr IS NULL OR confirmed_value_inr >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS projects_org_key_unique
  ON public.projects (org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS projects_org_status_idx ON public.projects (org_id, status);

-- --------------------------------------------------------------------------
-- 6. RLS: enabled on all five tables; one org-scoped SELECT policy each.
--    No write policies (writes stay on the service-role server path behind
--    requireOrgRole), no anon policies, no USING (true).
-- --------------------------------------------------------------------------
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contacts_member_read ON public.contacts;
CREATE POLICY contacts_member_read ON public.contacts
  FOR SELECT TO authenticated USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS opportunities_member_read ON public.opportunities;
CREATE POLICY opportunities_member_read ON public.opportunities
  FOR SELECT TO authenticated USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS crm_leads_member_read ON public.crm_leads;
CREATE POLICY crm_leads_member_read ON public.crm_leads
  FOR SELECT TO authenticated USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS crm_activities_member_read ON public.crm_activities;
CREATE POLICY crm_activities_member_read ON public.crm_activities
  FOR SELECT TO authenticated USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS projects_member_read ON public.projects;
CREATE POLICY projects_member_read ON public.projects
  FOR SELECT TO authenticated USING (public.is_org_member(org_id));

-- --------------------------------------------------------------------------
-- 7. Conversion and merge RPCs. SECURITY INVOKER (default): they run with
--    the caller's rights, and the only caller is the service-role server
--    path (grants below), which bypasses RLS. Tenant isolation therefore
--    lives INSIDE each function: every row touched is re-checked against
--    p_org_id, parent rows are locked before re-checking, and idempotency
--    keys make retries converge. Server Actions must still call
--    requireOrgRole first and record audit() after success.
-- --------------------------------------------------------------------------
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

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['crm_convert_opportunity(uuid,uuid,uuid,uuid,text)',
    'crm_convert_lead_to_project(uuid,uuid,text,boolean,numeric,numeric,date)',
    'crm_merge_contacts(uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

COMMIT;
