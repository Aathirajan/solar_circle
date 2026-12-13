-- End-to-end check of the CRM for a person with no company (after 09, 09c, 11b, 12, 16).
-- Runs as postgres inside one transaction that is always rolled back: leaves nothing behind.
-- Any failure raises; success ends with the notice "personal CRM workflow: all checks passed".
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000a001', 'wf-admin@example.test'),
  ('00000000-0000-4000-8000-00000000a002', 'wf-other@example.test');
INSERT INTO public.members (user_id, email, role, org_id) VALUES
  ('00000000-0000-4000-8000-00000000a001', 'wf-admin@example.test', 'admin', NULL),
  ('00000000-0000-4000-8000-00000000a002', 'wf-other@example.test', 'buyer', NULL);

SET LOCAL ROLE service_role;
DO $$
DECLARE
  me uuid := '00000000-0000-4000-8000-00000000a001'; other uuid := '00000000-0000-4000-8000-00000000a002';
  ws uuid; ws2 uuid; fac bigint; opp uuid; lead uuid; con uuid; act uuid; r jsonb;
BEGIN
  ws := public.sc_ensure_personal_workspace(me);
  IF public.sc_ensure_personal_workspace(me) IS DISTINCT FROM ws THEN RAISE EXCEPTION 'FAIL: second workspace created'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.members WHERE user_id = me AND org_id IS NULL AND role = 'admin') THEN
    RAISE EXCEPTION 'FAIL: platform admin row was changed'; END IF;
  ws2 := public.sc_ensure_personal_workspace(other);
  SELECT lead_id INTO fac FROM public.app_leads LIMIT 1;

  r := public.crm_save_opportunity(ws, me, fac, me); opp := (r->>'opportunity_id')::uuid;
  IF (public.crm_save_opportunity(ws, me, fac, me)->>'created')::boolean THEN RAISE EXCEPTION 'FAIL: saving twice duplicated'; END IF;
  lead := (public.crm_convert_opportunity(ws, opp, me, NULL, 'lead-for:' || opp)->>'lead_id')::uuid;
  con := (public.crm_create_contact(ws, me, 'WF Contact', '9840012345')->>'contact_id')::uuid;
  PERFORM public.crm_link_contact(ws, me, lead, con);
  act := (public.crm_log_activity(ws, me, lead, NULL, 'followup', 'Call back', now() + interval '1 day')->>'activity_id')::uuid;
  PERFORM public.crm_complete_activity(ws, me, act);
  PERFORM public.crm_assign_lead(ws, me, lead, me);
  PERFORM public.crm_set_stage(ws, me, lead, 'contacted');
  PERFORM public.crm_set_stage(ws, me, lead, 'qualified');
  BEGIN PERFORM public.crm_set_stage(ws, me, lead, 'proposal'); RAISE EXCEPTION 'FAIL: proposal without value';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM public.crm_set_deal(ws, me, lead, 5000000, current_date + 30);
  PERFORM public.crm_set_stage(ws, me, lead, 'proposal');
  PERFORM public.crm_set_stage(ws, me, lead, 'negotiation');

  -- Somebody else's workspace is closed in every direction.
  BEGIN PERFORM public.crm_set_stage(ws, other, lead, 'contacted'); RAISE EXCEPTION 'FAIL: stranger moved a lead';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_set_deal(ws, other, lead, 1, NULL); RAISE EXCEPTION 'FAIL: stranger set a deal';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_set_deal(ws2, other, lead, 1, NULL); RAISE EXCEPTION 'FAIL: cross-workspace deal';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_complete_activity(ws2, other, act); RAISE EXCEPTION 'FAIL: cross-workspace follow-up';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;

  PERFORM public.crm_convert_lead_to_project(ws, lead, 'wf');
  INSERT INTO public.brand_kits (org_id, company_name, primary_color) VALUES (ws, 'WF Solar', '#0a3b2a');
  INSERT INTO public.proposals (org_id, facility_lead_id, kwp) VALUES (ws, fac, 100);
  PERFORM set_config('wf.ws', ws::text, true);
END $$;

-- What each signed-in person can read through RLS, including the app's own joins.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a001","role":"authenticated"}', true),
       set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.crm_leads l JOIN public.opportunities o ON o.id = l.opportunity_id
      JOIN public.contacts c ON c.id = l.contact_id WHERE l.stage = 'won' AND o.snapshot ? 'enterprise_name') <> 1
    THEN RAISE EXCEPTION 'FAIL: owner cannot read own CRM'; END IF;
  IF (SELECT count(*) FROM public.brand_kits) <> 1 OR (SELECT count(*) FROM public.proposals) <> 1
    OR (SELECT count(*) FROM public.crm_activities WHERE done_at IS NOT NULL) <> 1 THEN RAISE EXCEPTION 'FAIL: owner reads'; END IF;
  BEGIN UPDATE public.proposals SET kwp = 1; RAISE EXCEPTION 'FAIL: browser role can write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a002","role":"authenticated"}', true),
       set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', true);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.crm_leads) OR EXISTS (SELECT 1 FROM public.opportunities) OR EXISTS (SELECT 1 FROM public.contacts)
    OR EXISTS (SELECT 1 FROM public.crm_activities) OR EXISTS (SELECT 1 FROM public.brand_kits) OR EXISTS (SELECT 1 FROM public.proposals)
    OR EXISTS (SELECT 1 FROM public.organizations WHERE id = current_setting('wf.ws')::uuid)
    THEN RAISE EXCEPTION 'FAIL: stranger can read the workspace'; END IF;
  RAISE NOTICE 'personal CRM workflow: all checks passed';
END $$;
ROLLBACK;
