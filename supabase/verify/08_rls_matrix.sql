
-- ============================================================================
-- 08_rls_matrix.sql — 10-case RLS isolation matrix for migration 08.
-- WHERE: Preview project sdqviulivyswrasldkgs ONLY. Never production.
-- HOW:  Supabase Dashboard > SQL editor, run section by section.
--       Test users are already created in Preview Auth.
--       Fixture IDs are FIXED UUIDs so every block is session-independent.
--       Write-test blocks end with ROLLBACK; nothing persists except the
--       Section A fixtures, removed in Section C.
-- EXPECTED outcomes are stated per case. Any deviation = FAIL, stop.
-- ============================================================================

-- Test users:
-- User A (Org A owner): 426a597d-4760-4275-a340-db9a07189267
-- User B (Org B admin): ea46176f-6b12-4a32-bb75-30d1ca76b31a

-- --------------------------------------------------------------------------
-- SECTION A — fixtures (run once).
-- Creates org A + org B, memberships, seats, and requests.
-- All four INSERTs below run in ONE transaction: any failure (wrong order,
-- missing table, constraint) rolls everything back, so a rerun always
-- starts clean and a missing org can never strand a member INSERT.
-- --------------------------------------------------------------------------

-- Pre-flight (read-only): the test users must not already have member rows —
-- first login auto-creates unlinked buyer rows that would collide on the
-- user_id unique constraint. Expect 0 rows. If unlinked leftovers from an
-- earlier run appear, remove them with the commented DELETE, then rerun.
SELECT user_id, org_id, email, role FROM public.members
WHERE user_id IN (
  '426a597d-4760-4275-a340-db9a07189267',
  'ea46176f-6b12-4a32-bb75-30d1ca76b31a'
);
-- DELETE FROM public.members
-- WHERE user_id IN (
--   '426a597d-4760-4275-a340-db9a07189267',
--   'ea46176f-6b12-4a32-bb75-30d1ca76b31a'
-- ) AND org_id IS NULL;

-- Role 'owner' below is the canary for migration 08: the dashboard-era
-- CHECK (admin/buyer only) rejects it. If this INSERT fails on a CHECK
-- violation, stop — 08 is not applied on this database.
BEGIN;

INSERT INTO public.organizations (id, name, phone, gstin)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'MATRIX ORG A', NULL, NULL),
  ('22222222-2222-2222-2222-222222222222', 'MATRIX ORG B', NULL, NULL);

-- No fake platform-admin row is created because members.user_id references
-- auth.users. Only the two real Dashboard test users are linked.

INSERT INTO public.members (user_id, org_id, email, role)
VALUES
  ('426a597d-4760-4275-a340-db9a07189267',
   '11111111-1111-1111-1111-111111111111',
   'matrix-a@example.invalid', 'owner'),
  ('ea46176f-6b12-4a32-bb75-30d1ca76b31a',
   '22222222-2222-2222-2222-222222222222',
   'matrix-b@example.invalid', 'admin');

-- status='active' is the observed live value.
INSERT INTO public.subscriptions
  (id, org_id, pincode, seat, price_monthly, status)
VALUES
  ('44444444-4444-4444-4444-444444444444',
   '11111111-1111-1111-1111-111111111111',
   '641001', 'exclusive', 0, 'active'),
  ('55555555-5555-5555-5555-555555555555',
   '22222222-2222-2222-2222-222222222222',
   '641002', 'shared', 0, 'active');

INSERT INTO public.reservation_requests
  (id, pincode, seat, company, contact_name, phone, email, user_id, status)
VALUES
  ('66666666-6666-6666-6666-666666666666',
   '641001', 'exclusive', 'MATRIX A CO', 'A Tester',
   '+910000000001', 'matrix-a@example.invalid',
   '426a597d-4760-4275-a340-db9a07189267', 'new'),
  ('77777777-7777-7777-7777-777777777777',
   '641002', 'shared', 'MATRIX B CO', 'B Tester',
   '+910000000002', 'matrix-b@example.invalid',
   'ea46176f-6b12-4a32-bb75-30d1ca76b31a', 'new');

COMMIT;

-- Sanity: run as SQL editor's privileged role. Expect 2 and 2.
SELECT count(*) AS orgs
FROM public.organizations
WHERE id IN (
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222'
);

SELECT count(*) AS members
FROM public.members
WHERE email LIKE 'matrix-%';

-- --------------------------------------------------------------------------
-- CASE 1 — anonymous access denied (expect 0 rows everywhere).
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE anon;

SELECT count(*) AS anon_orgs
FROM public.organizations;                 -- expect 0

SELECT count(*) AS anon_members
FROM public.members;                       -- expect 0

SELECT count(*) AS anon_subs
FROM public.subscriptions;                 -- expect 0

SELECT count(*) AS anon_reqs
FROM public.reservation_requests;          -- expect 0

SELECT count(*) AS anon_audit
FROM public.audit_log;                     -- expect 0

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 2 — Org A owner reads permitted Org A records.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  '426a597d-4760-4275-a340-db9a07189267';

SELECT id, name
FROM public.organizations;                 -- expect exactly ORG A

SELECT email, role, org_id
FROM public.members;                       -- expect only ORG A rows

SELECT pincode, seat, status
FROM public.subscriptions;                 -- expect only ORG A row

SELECT company, status
FROM public.reservation_requests;          -- expect only MATRIX A CO

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 3 — Org A member cannot read Org B records (expect all 0).
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  '426a597d-4760-4275-a340-db9a07189267';

SELECT count(*) AS b_orgs
FROM public.organizations
WHERE id = '22222222-2222-2222-2222-222222222222'; -- expect 0

SELECT count(*) AS b_members
FROM public.members
WHERE org_id = '22222222-2222-2222-2222-222222222222'; -- expect 0

SELECT count(*) AS b_subs
FROM public.subscriptions
WHERE org_id = '22222222-2222-2222-2222-222222222222'; -- expect 0

SELECT count(*) AS b_reqs
FROM public.reservation_requests
WHERE user_id = 'ea46176f-6b12-4a32-bb75-30d1ca76b31a'; -- expect 0

SELECT count(*) AS platform_row
FROM public.members
WHERE org_id IS NULL;                      -- expect 0

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 4 — Org A member cannot modify Org B records.
-- RLS filters hidden rows before the write.
-- Expect UPDATE 0 and DELETE 0, then verify unchanged as privileged role.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  '426a597d-4760-4275-a340-db9a07189267';

UPDATE public.subscriptions
SET status = 'ended'
WHERE id = '55555555-5555-5555-5555-555555555555';
-- expect UPDATE 0

DELETE FROM public.members
WHERE org_id = '22222222-2222-2222-2222-222222222222';
-- expect DELETE 0

ROLLBACK;

SELECT status AS b_sub_still
FROM public.subscriptions
WHERE id = '55555555-5555-5555-5555-555555555555';
-- expect active

SELECT count(*) AS b_members_still
FROM public.members
WHERE org_id = '22222222-2222-2222-2222-222222222222';
-- expect 1

-- --------------------------------------------------------------------------
-- CASE 5 — Org admin (User B) cannot grant platform-admin status.
-- Expect UPDATE 0, then verify unchanged.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  'ea46176f-6b12-4a32-bb75-30d1ca76b31a';

UPDATE public.members
SET org_id = NULL
WHERE user_id = 'ea46176f-6b12-4a32-bb75-30d1ca76b31a';
-- expect UPDATE 0

ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  'ea46176f-6b12-4a32-bb75-30d1ca76b31a';

UPDATE public.members
SET role = 'admin', org_id = NULL
WHERE user_id = 'ea46176f-6b12-4a32-bb75-30d1ca76b31a';
-- expect UPDATE 0

ROLLBACK;

SELECT role, org_id AS b_role_still
FROM public.members
WHERE user_id = 'ea46176f-6b12-4a32-bb75-30d1ca76b31a';
-- expect admin + Org B UUID

-- --------------------------------------------------------------------------
-- CASE 6 — Org role helper checks.
-- User B is an org-B admin, not an owner.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  'ea46176f-6b12-4a32-bb75-30d1ca76b31a';

SELECT public.has_org_role(
  '22222222-2222-2222-2222-222222222222',
  ARRAY['owner']
) AS b_is_owner;                           -- expect false

SELECT public.has_org_role(
  '22222222-2222-2222-2222-222222222222',
  ARRAY['admin']
) AS b_is_admin;                           -- expect true

SELECT public.is_org_member(
  '11111111-1111-1111-1111-111111111111'
) AS b_in_a;                               -- expect false

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 7 — NULL-org platform rows stay invisible to org users.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  '426a597d-4760-4275-a340-db9a07189267';

SELECT count(*) AS sees_platform
FROM public.members
WHERE org_id IS NULL;                      -- expect 0

ROLLBACK;

-- Informational: privileged role only. Not an authorization assertion.
SELECT count(*) AS platform_rows_exist
FROM public.members
WHERE org_id IS NULL;

-- --------------------------------------------------------------------------
-- CASE 8 — Reservation requests scoped to owner.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  'ea46176f-6b12-4a32-bb75-30d1ca76b31a';

SELECT company
FROM public.reservation_requests;
-- expect exactly MATRIX B CO

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 9 — Audit log unreadable to authenticated org users.
-- --------------------------------------------------------------------------

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" =
  '426a597d-4760-4275-a340-db9a07189267';

SELECT count(*) AS audit_visible
FROM public.audit_log;                     -- expect 0

ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 10 — Privileged SQL-editor/service-role visibility.
-- Run with the SQL editor's privileged role.
-- This is NOT a substitute for testing application Server Actions.
-- --------------------------------------------------------------------------

SELECT count(*) AS svc_orgs
FROM public.organizations
WHERE id IN (
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222'
);
-- expect 2

-- --------------------------------------------------------------------------
-- FIRST-LOGIN UNIQUENESS CHECK.
-- This INSERT is EXPECTED TO FAIL with a unique violation.
-- Run separately so the expected error does not interrupt other tests.
-- --------------------------------------------------------------------------

INSERT INTO public.members (user_id, org_id, email, role)
VALUES (
  '426a597d-4760-4275-a340-db9a07189267',
  '11111111-1111-1111-1111-111111111111',
  'matrix-dupe@example.invalid',
  'buyer'
);
-- EXPECTED: unique violation.
-- If this succeeds, STOP: uniqueness enforcement has failed.
-- Remove the duplicate fixture immediately if it unexpectedly succeeds:
-- DELETE FROM public.members
-- WHERE email = 'matrix-dupe@example.invalid';

-- --------------------------------------------------------------------------
-- SECTION C — CLEANUP.
-- Run only after collecting all test results.
-- Removes ONLY fixtures created by this matrix.
-- --------------------------------------------------------------------------

DELETE FROM public.subscriptions
WHERE id IN (
  '44444444-4444-4444-4444-444444444444',
  '55555555-5555-5555-5555-555555555555'
);

DELETE FROM public.reservation_requests
WHERE id IN (
  '66666666-6666-6666-6666-666666666666',
  '77777777-7777-7777-7777-777777777777'
);

DELETE FROM public.members
WHERE email LIKE 'matrix-%';

DELETE FROM public.organizations
WHERE id IN (
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222'
);

DELETE FROM public.audit_log
WHERE target LIKE '%11111111%'
   OR target LIKE '%22222222%'
   OR target LIKE 'matrix-%';

-- Final cleanup verification: both counts must be 0.

SELECT count(*) AS leftover
FROM public.organizations
WHERE id IN (
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222'
);

SELECT count(*) AS leftover_members
FROM public.members
WHERE email LIKE 'matrix-%';
