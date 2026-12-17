-- End-to-end check of 21 in one transaction that is always rolled back.
-- Any failure raises; success returns one row saying so.
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000c001', 'ml-boss@example.test'), ('00000000-0000-4000-8000-00000000c002', 'ml-a@example.test'), ('00000000-0000-4000-8000-00000000c003', 'ml-b@example.test');
INSERT INTO public.organizations (id, name) VALUES ('00000000-0000-4000-8000-00000000c0ff', 'Member access check');
INSERT INTO public.members (user_id, email, role, org_id) VALUES
  ('00000000-0000-4000-8000-00000000c001', 'ml-boss@example.test', 'owner', '00000000-0000-4000-8000-00000000c0ff'),
  ('00000000-0000-4000-8000-00000000c002', 'ml-a@example.test', 'buyer', '00000000-0000-4000-8000-00000000c0ff'),
  ('00000000-0000-4000-8000-00000000c003', 'ml-b@example.test', 'buyer', '00000000-0000-4000-8000-00000000c0ff');
SET LOCAL ROLE service_role;
DO $$
DECLARE org uuid := '00000000-0000-4000-8000-00000000c0ff'; a uuid := '00000000-0000-4000-8000-00000000c002'; b uuid := '00000000-0000-4000-8000-00000000c003';
  fac bigint; opp uuid; lead uuid; r jsonb; r2 jsonb;
BEGIN
  SELECT lead_id INTO fac FROM public.app_leads LIMIT 1;
  opp := (public.crm_save_opportunity(org, a, fac, a)->>'opportunity_id')::uuid;
  lead := (public.crm_convert_opportunity(org, opp, a, NULL, 'lead-for:' || opp)->>'lead_id')::uuid;
  IF (public.crm_convert_opportunity(org, opp, a, NULL, 'lead-for:' || opp)->>'lead_id')::uuid <> lead THEN RAISE EXCEPTION 'FAIL: starting twice made two leads'; END IF;
  BEGIN PERFORM public.crm_add_lead_contact(org, b, lead, 'Nope', '+919800000001'); RAISE EXCEPTION 'FAIL: teammate added a contact';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_add_lead_contact(org, a, lead, 'No channel'); RAISE EXCEPTION 'FAIL: contact without phone or email';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  r := public.crm_add_lead_contact(org, a, lead, 'Priya', '+919800000001'); r2 := public.crm_add_lead_contact(org, a, lead, 'Priya', '+919800000001');
  IF NOT (r->>'created')::boolean OR (r2->>'created')::boolean OR r->>'contact_id' <> r2->>'contact_id' THEN RAISE EXCEPTION 'FAIL: contact repeat'; END IF;
  PERFORM public.crm_set_stage(org, a, lead, 'qualified');
  BEGIN PERFORM public.crm_set_stage(org, a, lead, 'new'); RAISE EXCEPTION 'FAIL: member moved back';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_set_stage(org, a, lead, 'won'); RAISE EXCEPTION 'FAIL: member set won';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_set_stage(org, b, lead, 'lost', 'x'); RAISE EXCEPTION 'FAIL: teammate set lost';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.crm_set_stage(org, a, lead, 'lost'); RAISE EXCEPTION 'FAIL: lost without a reason';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM public.crm_set_stage(org, a, lead, 'lost', 'Chose another installer');
  BEGIN PERFORM public.crm_set_stage(org, a, lead, 'qualified'); RAISE EXCEPTION 'FAIL: member reopened';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.crm_set_stage(uuid,uuid,uuid,text,text)', 'public.crm_add_lead_contact(uuid,uuid,uuid,text,text,text)'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE') THEN RAISE EXCEPTION 'FAIL: grants on %', f; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'crm_owner') THEN RAISE EXCEPTION 'FAIL: owner of %', f; END IF;
  END LOOP;
END $$;
SELECT 'member lead access: all checks passed' AS result;
ROLLBACK;
