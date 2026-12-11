-- ============================================================================
-- 13_expo_trials.sql — Expo trial shares + reservation linkage
-- Status:
--  - PREVIEW (sdqviulivyswrasldkgs): APPLIED 2026-12-08, manually, as one
--    transaction (this file's BEGIN/COMMIT). DO NOT RERUN against preview:
--    the preconditions below would abort it. The service_role REVOKE in
--    section 1 was added afterwards and applied to preview separately the
--    same day (Phase 7B); the file now describes the final intended state.
--  - PRODUCTION: NOT APPLIED. Never apply without an explicit go-ahead and
--    a verified backup.
--  - No migration ledger records this file (see supabase/README.md).
--
-- APPLY GATES:
--  1. Target project verified (dashboard context AND request URL).
--  2. Backup verified.
--  3. Run section 0 of supabase/verify/13_verify_trials.sql first (read-only):
--     it lists any live exclusive reservations that would collide with the new
--     partial unique index. If it returns rows, STOP and resolve them by hand.
--     This migration also refuses to proceed (RAISE, whole transaction rolls
--     back, nothing changed) when such duplicates exist. It never deletes or
--     edits existing rows.
--
-- DESIGN:
--  - trial_shares: one row per founder "Send on WhatsApp". RLS on, no
--    policies, no anon/authenticated privileges: only the server (service
--    role) reads/writes it. The public /t/[token] page reads through the
--    server, never through PostgREST with a user key.
--  - sc_trial_open(token): atomic view counter for the public page; returns
--    the row only while unexpired. SECURITY DEFINER, empty search_path,
--    EXECUTE for service_role only (11_rate_limit_rpc.sql precedent).
--  - reservation_requests gains three NULLABLE columns (source,
--    trial_share_id, hold_until). Existing rows and writers are unaffected.
--    A partial UNIQUE index on trial_share_id allows one follow-up request
--    per share (/join, source 'expo_trial'); the request is ONE row whose
--    leads are the share's lead_ids, so creating it is a single atomic insert.
--  - One live exclusive reservation per pincode: partial unique index on
--    seat = 'exclusive' AND status IN ('held','active'). Existing statuses
--    (new/contacted/won/lost) are outside the predicate, so current data and
--    the existing admin triage flow are unaffected.
--  - No existing pipeline table, job, view or policy is touched.
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Preconditions. Fail loudly instead of adopting unknown objects, so the
--    rollback can safely remove everything this file adds.
-- --------------------------------------------------------------------------
DO $$
DECLARE
  v_dupes text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                 WHERE table_schema = 'public' AND table_name = 'reservation_requests') THEN
    RAISE EXCEPTION 'public.reservation_requests is absent: apply the app tables first';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'trial_shares') THEN
    RAISE EXCEPTION 'public.trial_shares already exists: reconcile by hand before applying 13';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'reservation_requests'
               AND column_name IN ('source', 'trial_share_id', 'hold_until')) THEN
    RAISE EXCEPTION 'reservation_requests already has source/trial_share_id/hold_until: reconcile by hand before applying 13';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes
             WHERE schemaname = 'public'
               AND indexname IN ('reservation_requests_live_exclusive_pin', 'reservation_requests_trial_share',
                                 'trial_shares_pincode', 'trial_shares_lead_ids')) THEN
    RAISE EXCEPTION 'an index named by 13 already exists: reconcile by hand before applying 13';
  END IF;

  -- Read-only duplicate check for the new live-exclusive index. Reports the
  -- colliding rows and aborts; never deletes or modifies them.
  SELECT string_agg(format('%s (%s rows: %s)', pincode, n, ids), '; ')
    INTO v_dupes
    FROM (SELECT pincode, count(*) AS n, string_agg(id::text, ',') AS ids
            FROM public.reservation_requests
           WHERE seat = 'exclusive' AND status IN ('held', 'active')
           GROUP BY pincode HAVING count(*) > 1) d;
  IF v_dupes IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate live exclusive reservations, resolve by hand first: %', v_dupes;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 1. trial_shares
-- --------------------------------------------------------------------------
CREATE TABLE public.trial_shares (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token           text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{32}$'),
  pincode         text NOT NULL CHECK (pincode ~ '^[0-9]{6}$'),
  lead_ids        bigint[] NOT NULL CHECK (cardinality(lead_ids) BETWEEN 1 AND 3),
  substitute_note text,
  phone           text NOT NULL CHECK (phone ~ '^[0-9]{8,15}$'),
  company         text,
  contact_name    text,
  sent_by         text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL DEFAULT now() + interval '7 days',
  first_opened_at timestamptz,
  view_count      integer NOT NULL DEFAULT 0,
  last_opened_at  timestamptz
);

CREATE INDEX trial_shares_pincode ON public.trial_shares (pincode);
CREATE INDEX trial_shares_lead_ids ON public.trial_shares USING gin (lead_ids);

ALTER TABLE public.trial_shares ENABLE ROW LEVEL SECURITY;
-- Supabase default privileges grant new public tables to anon/authenticated:
-- take them away explicitly. No policies are created.
REVOKE ALL ON public.trial_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trial_shares TO service_role;
-- The same default privileges also give service_role every other table
-- privilege; the server only needs SELECT/INSERT/UPDATE.
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.trial_shares FROM service_role;

-- --------------------------------------------------------------------------
-- 2. Atomic open-and-count for the public trial page.
-- --------------------------------------------------------------------------
CREATE FUNCTION public.sc_trial_open(p_token text, p_count boolean DEFAULT true)
RETURNS SETOF public.trial_shares
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32}$' THEN
    RETURN;
  END IF;
  IF p_count THEN
    -- Fixed increment of exactly one per successful open; the caller can only
    -- choose whether to count (p_count), never by how much. token is UNIQUE,
    -- so at most one row changes; concurrent opens serialize on the row lock.
    RETURN QUERY
      WITH opened AS (
        UPDATE public.trial_shares t
           SET view_count = t.view_count + 1,
               first_opened_at = COALESCE(t.first_opened_at, now()),
               last_opened_at = now()
         WHERE t.token = p_token AND t.expires_at > now()
        RETURNING t.*
      )
      SELECT * FROM opened;
  ELSE
    RETURN QUERY
      SELECT t.* FROM public.trial_shares t
       WHERE t.token = p_token AND t.expires_at > now();
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.sc_trial_open(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sc_trial_open(text, boolean) TO service_role;

-- --------------------------------------------------------------------------
-- 3. reservation_requests: nullable linkage columns + live-exclusive guard.
-- --------------------------------------------------------------------------
ALTER TABLE public.reservation_requests
  ADD COLUMN source text,
  ADD COLUMN trial_share_id uuid REFERENCES public.trial_shares (id) ON DELETE SET NULL,
  ADD COLUMN hold_until timestamptz;

-- One follow-up request per trial share: /join answers a repeat as "already
-- requested", and this closes the check-then-insert race at the database.
-- Partial, so every existing row (trial_share_id NULL) is unaffected.
CREATE UNIQUE INDEX reservation_requests_trial_share
  ON public.reservation_requests (trial_share_id)
  WHERE trial_share_id IS NOT NULL;

CREATE UNIQUE INDEX reservation_requests_live_exclusive_pin
  ON public.reservation_requests (pincode)
  WHERE seat = 'exclusive' AND status IN ('held', 'active');

COMMIT;
