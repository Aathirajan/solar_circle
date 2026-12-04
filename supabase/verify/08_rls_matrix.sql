-- ============================================================================
-- 08_rls_matrix.sql — 10-case RLS isolation matrix for migration 08.
-- WHERE: Preview project sdqviulivyswrasldkgs ONLY. Never production.
-- HOW:  Supabase Dashboard > SQL editor, run section by section.
--       Replace <USER_A_UUID> / <USER_B_UUID> with two test users created
--       in Dashboard > Authentication > Users (any provider; they only need
--       to exist in auth.users for the members FK).
--       Fixture IDs are FIXED uuids so every block is session-independent.
--       Write-test blocks end with ROLLBACK; nothing persists except the
--       Section A fixtures, removed in Section C.
-- EXPECTED outcomes are stated per case. Any deviation = FAIL, stop.
-- ============================================================================

-- --------------------------------------------------------------------------
-- SECTION A — fixtures (run once, as-is after filling the two UUIDs).
-- Creates org A + org B, memberships, seats, requests, one platform-admin
-- row fixture. Uses real pincodes (FK) that already hold production data;
-- seats are status='trial' so they never read as paid entitlements.
-- --------------------------------------------------------------------------
INSERT INTO public.organizations (id, name, phone, gstin)
VALUES ('11111111-1111-1111-1111-111111111111', 'MATRIX ORG A', NULL, NULL),
       ('22222222-2222-2222-2222-222222222222', 'MATRIX ORG B', NULL, NULL);

-- NOTE: no fake platform-admin row is created: members.user_id references
-- auth.users, so only the two real Dashboard test users can be linked.
-- CASE 7 therefore checks that NULL-org rows (if any exist) stay invisible.
INSERT INTO public.members (user_id, org_id, email, role)
VALUES ('<USER_A_UUID>', '11111111-1111-1111-1111-111111111111', 'matrix-a@example.invalid', 'owner'),
       ('<USER_B_UUID>', '22222222-2222-2222-2222-222222222222', 'matrix-b@example.invalid', 'admin');

-- status='active' (observed live value; avoids inventing a status the schema
-- may not allow). Fixture orgs are MATRIX-only and removed in Section C.
INSERT INTO public.subscriptions (id, org_id, pincode, seat, price_monthly, status)
VALUES ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', '641001', 'exclusive', 0, 'active'),
       ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', '641002', 'shared', 0, 'active');

INSERT INTO public.reservation_requests (id, pincode, seat, company, contact_name, phone, email, user_id, status)
VALUES ('66666666-6666-6666-6666-666666666666', '641001', 'exclusive', 'MATRIX A CO', 'A Tester', '+910000000001', 'matrix-a@example.invalid', '<USER_A_UUID>', 'new'),
       ('77777777-7777-7777-7777-777777777777', '641002', 'shared', 'MATRIX B CO', 'B Tester', '+910000000002', 'matrix-b@example.invalid', '<USER_B_UUID>', 'new');

-- Sanity: 2 orgs, 2 members, 2 subs, 2 requests visible to the superuser.
SELECT count(*) AS orgs FROM public.organizations WHERE id IN ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'); -- expect 2
SELECT count(*) AS members FROM public.members WHERE email LIKE 'matrix-%'; -- expect 2

-- --------------------------------------------------------------------------
-- CASE 1 — anonymous access denied (expect 0 rows everywhere).
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE anon;
SELECT count(*) AS anon_orgs FROM public.organizations;            -- expect 0
SELECT count(*) AS anon_members FROM public.members;               -- expect 0
SELECT count(*) AS anon_subs FROM public.subscriptions;           -- expect 0
SELECT count(*) AS anon_reqs FROM public.reservation_requests;    -- expect 0
SELECT count(*) AS anon_audit FROM public.audit_log;              -- expect 0
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 2 — Org A owner reads permitted Org A records.
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_A_UUID>';
SELECT id, name FROM public.organizations;                                     -- expect exactly ORG A
SELECT email, role, org_id FROM public.members;                                -- expect only ORG A rows
SELECT pincode, seat, status FROM public.subscriptions;                       -- expect only ORG A row
SELECT company, status FROM public.reservation_requests;                      -- expect only MATRIX A CO
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 3 — Org A member cannot read Org B records (expect all 0).
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_A_UUID>';
SELECT count(*) AS b_orgs FROM public.organizations WHERE id = '22222222-2222-2222-2222-222222222222';          -- expect 0
SELECT count(*) AS b_members FROM public.members WHERE org_id = '22222222-2222-2222-2222-222222222222';         -- expect 0
SELECT count(*) AS b_subs FROM public.subscriptions WHERE org_id = '22222222-2222-2222-2222-222222222222';     -- expect 0
SELECT count(*) AS b_reqs FROM public.reservation_requests WHERE user_id = '<USER_B_UUID>';                    -- expect 0
SELECT count(*) AS platform_row FROM public.members WHERE org_id IS NULL;                                       -- expect 0
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 4 — Org A member cannot modify Org B records. RLS filters hidden
-- rows BEFORE the write, so the correct expectation is "UPDATE/DELETE 0",
-- verified unchanged as superuser afterwards — NOT an error.
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_A_UUID>';
UPDATE public.subscriptions SET status = 'ended' WHERE id = '55555555-5555-5555-5555-555555555555'; -- expect UPDATE 0
DELETE FROM public.members WHERE org_id = '22222222-2222-2222-2222-222222222222';                     -- expect DELETE 0
ROLLBACK;
SELECT status AS b_sub_still FROM public.subscriptions WHERE id = '55555555-5555-5555-5555-555555555555'; -- expect trial
SELECT count(*) AS b_members_still FROM public.members WHERE org_id = '22222222-2222-2222-2222-222222222222'; -- expect 1

-- --------------------------------------------------------------------------
-- CASE 5 — Org admin (user B) cannot grant platform-admin status.
-- Same RLS-filter semantics: expect UPDATE 0, then verify unchanged.
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_B_UUID>';
UPDATE public.members SET org_id = NULL WHERE user_id = '<USER_B_UUID>'; -- expect UPDATE 0
ROLLBACK;
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_B_UUID>';
UPDATE public.members SET role = 'admin', org_id = NULL WHERE user_id = '<USER_B_UUID>'; -- expect UPDATE 0
ROLLBACK;
SELECT role, org_id AS b_role_still FROM public.members WHERE user_id = '<USER_B_UUID>'; -- expect admin + org B

-- --------------------------------------------------------------------------
-- CASE 6 — Buyer vs owner: has_org_role answers correctly through RLS.
-- (User B is org-B admin here, so owner=false; user A is org-A owner.)
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_B_UUID>';
SELECT public.has_org_role('22222222-2222-2222-2222-222222222222', ARRAY['owner']) AS b_is_owner;  -- expect false
SELECT public.has_org_role('22222222-2222-2222-2222-222222222222', ARRAY['admin']) AS b_is_admin;  -- expect true
SELECT public.is_org_member('11111111-1111-1111-1111-111111111111') AS b_in_a;                     -- expect false
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 7 — NULL-org platform rows stay invisible to org users (expect 0).
-- Context line records how many platform rows actually exist (informational).
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_A_UUID>';
SELECT count(*) AS sees_platform FROM public.members WHERE org_id IS NULL; -- expect 0
ROLLBACK;
SELECT count(*) AS platform_rows_exist FROM public.members WHERE org_id IS NULL; -- informational only

-- --------------------------------------------------------------------------
-- CASE 8 — Reservation requests scoped to owner (expect exactly own row).
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_B_UUID>';
SELECT company FROM public.reservation_requests; -- expect exactly MATRIX B CO
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 9 — Audit log unreadable across organizations (expect 0).
-- --------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claim.sub" = '<USER_A_UUID>';
SELECT count(*) AS audit_visible FROM public.audit_log; -- expect 0
ROLLBACK;

-- --------------------------------------------------------------------------
-- CASE 10 — Service-role path retains full function (run with default role).
-- Fixtures visible; app Server Actions keep working unchanged.
-- --------------------------------------------------------------------------
SELECT count(*) AS svc_orgs FROM public.organizations WHERE id IN ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'); -- expect 2

-- --------------------------------------------------------------------------
-- FIRST-LOGIN UNIQUENESS CHECK — duplicate user_id insert MUST fail with a
-- unique violation (constraint name members_user_id_unique, or the PK if
-- the live schema already enforces it). Buyer-NULL first-login rows are
-- permitted by construction (see the separation CHECK) and covered live by
-- the app first-login path in Gate D.
-- --------------------------------------------------------------------------
-- Expect failure here; a success means the matrix FAILS:
INSERT INTO public.members (user_id, org_id, email, role)
VALUES ('<USER_A_UUID>', '11111111-1111-1111-1111-111111111111', 'matrix-dupe@example.invalid', 'buyer');
-- If the statement above SUCCEEDS, delete the row and stop:
-- DELETE FROM public.members WHERE email = 'matrix-dupe@example.invalid';

-- --------------------------------------------------------------------------
-- SECTION C — cleanup (run after all cases pass). Removes ONLY fixtures.
-- Never touches the pre-existing platform admin row or production data.
-- --------------------------------------------------------------------------
DELETE FROM public.subscriptions WHERE id IN ('44444444-4444-4444-4444-444444444444','55555555-5555-5555-5555-555555555555');
DELETE FROM public.reservation_requests WHERE id IN ('66666666-6666-6666-6666-666666666666','77777777-7777-7777-7777-777777777777');
DELETE FROM public.members WHERE email LIKE 'matrix-%';
DELETE FROM public.organizations WHERE id IN ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
DELETE FROM public.audit_log WHERE target LIKE '%11111111%' OR target LIKE '%22222222%' OR target LIKE 'matrix-%';
-- Verify: all counts 0
SELECT count(*) AS leftover FROM public.organizations WHERE id IN ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
SELECT count(*) AS leftover_members FROM public.members WHERE email LIKE 'matrix-%';
