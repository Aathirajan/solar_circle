-- End-to-end check of 19 in one transaction that is always rolled back.
-- Any failure raises; success returns one row saying so.
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000b001', 'ss-me@example.test'), ('00000000-0000-4000-8000-00000000b002', 'ss-other@example.test');
INSERT INTO public.members (user_id, email, role, org_id) VALUES
  ('00000000-0000-4000-8000-00000000b001', 'ss-me@example.test', 'buyer', NULL), ('00000000-0000-4000-8000-00000000b002', 'ss-other@example.test', 'buyer', NULL);
SET LOCAL ROLE service_role;
DO $$
DECLARE me uuid := '00000000-0000-4000-8000-00000000b001'; other uuid := '00000000-0000-4000-8000-00000000b002';
  ws uuid; ws2 uuid; fac bigint; opp uuid; lead uuid; r jsonb;
BEGIN
  ws := public.sc_ensure_personal_workspace(me); ws2 := public.sc_ensure_personal_workspace(other);
  SELECT lead_id INTO fac FROM public.app_leads LIMIT 1;
  opp := (public.crm_save_opportunity(ws, me, fac, me)->>'opportunity_id')::uuid;
  lead := (public.crm_convert_opportunity(ws, opp, me, NULL, 'lead-for:' || opp)->>'lead_id')::uuid;
  r := public.crm_log_call(ws, me, lead, 'no_answer');
  IF (r->>'moved')::boolean THEN RAISE EXCEPTION 'FAIL: unanswered call moved the stage'; END IF;
  r := public.crm_log_call(ws, me, lead, 'connected', 'hot', 'Spoke to MD', now() + interval '2 days');
  IF NOT (r->>'moved')::boolean THEN RAISE EXCEPTION 'FAIL: answered call did not move the stage'; END IF;
  PERFORM public.crm_set_solar(ws, me, lead, '{"monthly_bill_inr": 250000, "connection": "ht", "lead_id": "00000000-0000-4000-8000-000000000000"}');
  PERFORM public.crm_set_solar(ws, me, lead, '{"site_visit_on": "2026-12-20"}');
  BEGIN PERFORM public.crm_set_solar(ws, me, lead, '{"connection": "bad"}'); RAISE EXCEPTION 'FAIL: bad value accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.crm_set_solar(ws, other, lead, '{"interest": "cold"}'); RAISE EXCEPTION 'FAIL: stranger edited';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_log_call(ws2, other, lead, 'connected'); RAISE EXCEPTION 'FAIL: cross-workspace call';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000b001","role":"authenticated"}', true), set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b001', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.crm_solar WHERE interest = 'hot' AND monthly_bill_inr = 250000 AND connection = 'ht' AND site_visit_on = '2026-12-20') <> 1 THEN RAISE EXCEPTION 'FAIL: details were not kept together'; END IF;
  IF (SELECT count(*) FROM public.crm_activities WHERE type = 'call' AND outcome IS NOT NULL) <> 2 THEN RAISE EXCEPTION 'FAIL: calls'; END IF;
  IF (SELECT count(*) FROM public.crm_activities WHERE type = 'followup' AND due_at IS NOT NULL) <> 1 THEN RAISE EXCEPTION 'FAIL: follow-up'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000b002","role":"authenticated"}', true), set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b002', true);
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.crm_solar) THEN RAISE EXCEPTION 'FAIL: stranger reads details'; END IF; END $$;
RESET ROLE;
SELECT 'solar sales: all checks passed' AS result;
ROLLBACK;
