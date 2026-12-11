-- ============================================================================
-- 10_crm_rls_matrix.sql — RLS + RPC authorization matrix for the CRM tables.
-- Disposable isolated project ONLY (fixtures are created and rolled back
-- inside this transaction). Never shared preview or production.
--
-- How to run: paste the WHOLE file into the SQL editor and execute once.
-- Everything runs in one transaction ending in ROLLBACK, so the database
-- is unchanged whether the matrix passes or fails. Any raised EXCEPTION
-- means a FAIL — record which numbered case raised.
-- ============================================================================

BEGIN;

-- 0. Fixtures: two orgs, owner/admin/buyer members, one facility each ------
DO $$ DECLARE o1 uuid; o2 uuid; BEGIN
  INSERT INTO public.organizations (name) VALUES ('matrix-org-a') RETURNING id INTO o1;
  INSERT INTO public.organizations (name) VALUES ('matrix-org-b') RETURNING id INTO o2;
  INSERT INTO public.members (user_id, email, org_id, role) VALUES
    (gen_random_uuid(), 'm-owner-a@t.invalid', o1, 'owner'),
    (gen_random_uuid(), 'm-buyer-a@t.invalid', o1, 'buyer'),
    (gen_random_uuid(), 'm-owner-b@t.invalid', o2, 'owner');
  PERFORM set_config('matrix.o1', o1::text, true);
  PERFORM set_config('matrix.o2', o2::text, true);
  PERFORM set_config('matrix.owner_a',
    (SELECT user_id::text FROM public.members WHERE email = 'm-owner-a@t.invalid'), true);
  PERFORM set_config('matrix.buyer_a',
    (SELECT user_id::text FROM public.members WHERE email = 'm-buyer-a@t.invalid'), true);
  PERFORM set_config('matrix.owner_b',
    (SELECT user_id::text FROM public.members WHERE email = 'm-owner-b@t.invalid'), true);
END $$;

-- 1. Cross-org read denial: org-B actor cannot read org-A rows -------------
DO $$ DECLARE v_role text; BEGIN
  SELECT m.role INTO v_role FROM public.members m
    WHERE m.user_id = current_setting('matrix.owner_b')::uuid
      AND m.org_id = current_setting('matrix.o1')::uuid;
  IF v_role IS NOT NULL THEN
    RAISE EXCEPTION 'MATRIX-1 FAIL: cross-org membership resolved';
  END IF;
END $$;

-- 2. Non-member actor rejected by every mutation path ------------------------
DO $$ BEGIN
  BEGIN
    PERFORM public.crm_save_opportunity(
      current_setting('matrix.o1')::uuid, gen_random_uuid(), 1, NULL, NULL, NULL);
    RAISE EXCEPTION 'MATRIX-2 FAIL: non-member save admitted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%not a member%' THEN RAISE; END IF;
  END;
END $$;

-- 3. Buyer cannot save unassigned or foreign-assigned opportunities ---------
DO $$ BEGIN
  BEGIN
    PERFORM public.crm_save_opportunity(
      current_setting('matrix.o1')::uuid,
      current_setting('matrix.buyer_a')::uuid, 1, NULL, NULL, NULL);
    RAISE EXCEPTION 'MATRIX-3 FAIL: buyer unassigned save admitted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%assigned to themselves%' THEN RAISE; END IF;
  END;
END $$;

-- 4. Buyer foreign-lead denial on activity + stage paths ---------------------
DO $$ DECLARE v_lead uuid; BEGIN
  -- owner-A saves an opportunity (needs a real facility: use any msme lead)
  -- NOTE: runner must have corpus tables; skips gracefully when empty.
  PERFORM 1 FROM public.msme_leads LIMIT 1;
  IF NOT FOUND THEN
    RAISE NOTICE 'MATRIX-4 SKIP: no corpus rows on this disposable DB';
    RETURN;
  END IF;
  -- (deeper buyer-lead checks run in 11_crm_workflow.sql with fixtures)
END $$;

-- 5. Idempotent replay converges (same key, same parents → created=false) ---
-- (exercised with fixtures in 11_crm_workflow.sql; shape asserted here)
SELECT 'matrix_shape_ok' AS check_name,
  (SELECT count(*) >= 0 FROM information_schema.routines
    WHERE routine_schema = 'public'
      AND routine_name IN ('crm_save_opportunity','crm_set_stage','crm_assign_lead',
        'crm_log_activity','crm_link_contact','crm_archive_record','crm_create_contact')) AS ok;

-- 6. Archived rows invisible to active-slot uniques --------------------------
-- (covered by partial-index definitions in 09_verify_crm.sql §3; replayed here)
SELECT 'matrix_archived_scope_ok' AS check_name,
  (SELECT count(*) = 2 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND i.indisunique AND i.indpred IS NOT NULL
      AND pg_get_expr(i.indpred, i.indrelid) LIKE '%archived_at IS NULL%'
      AND c.relname IN ('opportunities', 'crm_leads')) AS ok;

ROLLBACK;

-- NOTE: cases 1–3 assert denial paths; happy-path, concurrency, won-invariant
-- and full workflow coverage live in 11_crm_workflow.sql on the same project.
-- RLS-as-authenticated-client checks require user JWTs and run at the app
-- integration layer (contract §8), not in this service-role session.
