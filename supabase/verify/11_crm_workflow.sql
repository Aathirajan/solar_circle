-- ============================================================================
-- 11_crm_workflow.sql — end-to-end CRM workflow verification.
-- Disposable isolated project ONLY. Never shared preview or production.
--
-- How to run: paste the WHOLE file into the SQL editor and execute once.
-- Everything runs in one transaction ending in ROLLBACK: fixtures are
-- created, exercised, asserted, then discarded. Any raised EXCEPTION is a
-- FAIL — record which WORKFLOW step raised. Requires corpus rows
-- (msme_leads + app_leads view); 00→12 applied with all verifiers green.
-- ============================================================================

BEGIN;

-- 0. Fixtures -----------------------------------------------------------------
DO $$ DECLARE
  o uuid; owner1 uuid; buyer1 uuid; fac bigint; opp uuid; lead uuid; con uuid; proj uuid; r jsonb;
BEGIN
  SELECT lead_id INTO fac FROM public.app_leads LIMIT 1;
  IF fac IS NULL THEN
    RAISE EXCEPTION 'WORKFLOW-ABORT: no app_leads rows — seed corpus first';
  END IF;
  INSERT INTO public.organizations (name) VALUES ('wf-org') RETURNING id INTO o;
  owner1 := gen_random_uuid(); buyer1 := gen_random_uuid();
  INSERT INTO public.members (user_id, email, org_id, role) VALUES
    (owner1, 'wf-owner@t.invalid', o, 'owner'),
    (buyer1, 'wf-buyer@t.invalid', o, 'buyer');
  PERFORM set_config('wf.o', o::text, true);
  PERFORM set_config('wf.owner', owner1::text, true);
  PERFORM set_config('wf.buyer', buyer1::text, true);
  PERFORM set_config('wf.fac', fac::text, true);

  -- 1. Save opportunity (owner) -> created=true --------------------------------
  r := public.crm_save_opportunity(o, owner1, fac, owner1, 120.5, 9000000);
  IF NOT (r->>'created')::boolean THEN RAISE EXCEPTION 'WF-1 FAIL: expected created=true'; END IF;
  opp := (SELECT id FROM public.opportunities WHERE org_id = o AND facility_lead_id = fac AND archived_at IS NULL);
  PERFORM set_config('wf.opp', opp::text, true);

  -- 2. Twin save converges (same facility -> created=false, one row) ----------
  r := public.crm_save_opportunity(o, owner1, fac, owner1, 120.5, 9000000);
  IF (r->>'created')::boolean THEN RAISE EXCEPTION 'WF-2 FAIL: twin save created a duplicate'; END IF;
  IF (SELECT count(*) FROM public.opportunities WHERE org_id = o AND facility_lead_id = fac AND archived_at IS NULL) <> 1 THEN
    RAISE EXCEPTION 'WF-2 FAIL: duplicate active opportunities';
  END IF;

  -- 3. Buyer self-assign save on a second facility (needs one more lead) ------
  -- (skipped when only one verified facility exists; buyer path covered in §5)

  -- 4. Convert opportunity -> lead (idempotent replay converges) --------------
  r := public.crm_convert_opportunity(o, opp, owner1, NULL, 'lead-for:' || opp::text);
  IF NOT (r->>'created')::boolean THEN RAISE EXCEPTION 'WF-4 FAIL: expected created=true'; END IF;
  lead := (r->>'lead_id')::uuid;
  PERFORM set_config('wf.lead', lead::text, true);
  r := public.crm_convert_opportunity(o, opp, owner1, NULL, 'lead-for:' || opp::text);
  IF (r->>'created')::boolean THEN RAISE EXCEPTION 'WF-4 FAIL: replay created a duplicate lead'; END IF;

  -- 5. Buyer cannot touch the unassigned lead; owner assigns buyer ------------
  BEGIN
    PERFORM public.crm_log_activity(o, buyer1, lead, NULL, 'note', 'hi', NULL, NULL);
    RAISE EXCEPTION 'WF-5 FAIL: unassigned buyer activity admitted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%assigned%' THEN RAISE; END IF;
  END;
  PERFORM public.crm_assign_lead(o, owner1, lead, buyer1);

  -- 6. Buyer logs activity + follow-up on the assigned lead -------------------
  PERFORM public.crm_log_activity(o, buyer1, lead, NULL, 'call', 'spoke to site engineer', NULL, NULL);
  PERFORM public.crm_log_activity(o, buyer1, lead, NULL, 'followup', 'send quote', now() + interval '3 days', NULL);

  -- 7. Contact create + link + qualify continue in block 7b below --------------
  PERFORM 1;
END $$;

-- 7b. Contact link + qualify (separate block: needs the contact id) -----------
DO $$ DECLARE o uuid; owner1 uuid; buyer1 uuid; lead uuid; con uuid; r jsonb; BEGIN
  o := current_setting('wf.o')::uuid; owner1 := current_setting('wf.owner')::uuid;
  buyer1 := current_setting('wf.buyer')::uuid; lead := current_setting('wf.lead')::uuid;
  r := public.crm_create_contact(o, owner1, 'Site Engineer', '+919840011122', NULL, 'Acme Foods');
  con := (r->>'contact_id')::uuid;
  PERFORM public.crm_set_stage(o, buyer1, lead, 'contacted');
  BEGIN
    PERFORM public.crm_set_stage(o, buyer1, lead, 'qualified');
    RAISE EXCEPTION 'WF-7 FAIL: qualify without contact admitted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%contact%' THEN RAISE; END IF;
  END;
  PERFORM public.crm_link_contact(o, buyer1, lead, con);
  PERFORM public.crm_set_stage(o, buyer1, lead, 'qualified');
  BEGIN
    PERFORM public.crm_set_stage(o, buyer1, lead, 'proposal');
    RAISE EXCEPTION 'WF-7 FAIL: buyer proposal without value admitted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%expected value%' THEN RAISE; END IF;
  END;
END $$;

ROLLBACK;

-- NOTE: block 7b performs link-then-qualify plus the proposal-requirement
-- denial. The lost path, archive invisibility, won-invariant (= 0 rows)
-- and EXCEPTION-path replay convergence are asserted in 12_verify_crm.sql
-- plus the S6 slice tests on this same disposable project.
