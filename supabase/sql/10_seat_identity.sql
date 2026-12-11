-- ============================================================================
-- 10_seat_identity.sql — seat-allocation + first-login identity backstops
-- Status: AUTHORED, NOT APPLIED. Preview-first; never against production.
-- Run ONLY against preview ref sdqviulivyswrasldkgs. Never against production
-- ref ocxlnsubntsrmexxpqwr.
--
-- APPLY GATES (all must pass before running, including reruns):
--  1. Target verified as the Preview project (independent check: dashboard
--     project context AND request URL).
--  2. Production backup verified.
--  3. No duplicate rows under the new indexes (the CREATE statements fail
--     loudly instead of merging data — clean duplicates in the dashboard
--     first; preview has 0 subscriptions so this is expected to pass).
--
-- DESIGN: the application keeps its seatGrantDecision pre-check, but the
-- check-then-insert window is closed at the database:
--  - one active row per (org, pincode): repeat grants replay idempotently
--    instead of doubling rows;
--  - one active exclusive seat per pincode: mutual exclusion holds even
--    under concurrent admins (shared cap of 3 stays an app-level check).
--  - one row per members.user_id: concurrent first logins collapse onto the
--    winner's row (lib/viewer.ts already re-selects on 23505).
-- RLS posture is unchanged by this file (see 08 for policies).
-- ============================================================================

BEGIN;

-- 0. Mandatory preconditions. Fail loudly with the dashboard fix.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'subscriptions') THEN
    RAISE EXCEPTION 'public.subscriptions is absent: restore or version the dashboard app tables first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'members') THEN
    RAISE EXCEPTION 'public.members is absent: restore or version the dashboard app tables first';
  END IF;
END $$;

-- 1. One active seat row per (org, pincode): repeat grants are idempotent.
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_org_pin_active_unique
  ON public.subscriptions (org_id, pincode)
  WHERE status = 'active';

-- 2. One active exclusive seat per pincode: mutual exclusion under concurrency.
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_exclusive_pin_unique
  ON public.subscriptions (pincode)
  WHERE seat = 'exclusive' AND status = 'active';

-- 3. One members row per user: first-login race collapses onto the winner.
CREATE UNIQUE INDEX IF NOT EXISTS members_user_id_unique
  ON public.members (user_id);

COMMIT;
