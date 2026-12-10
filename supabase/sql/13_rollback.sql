-- ============================================================================
-- 13_rollback.sql — MANUAL-ONLY rollback for 13_expo_trials.sql.
-- Removes ONLY the objects 13 introduced (13's preconditions guarantee none
-- of them pre-existed). Existing reservation_requests columns, rows, RLS and
-- every pipeline object are untouched.
--
-- DATA LOSS WARNING: dropping trial_shares and the three reservation_requests
-- columns discards every trial share, view count and expo linkage recorded
-- since 13 was applied. Export /booth/followups first if that data matters.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS public.reservation_requests_live_exclusive_pin;
DROP INDEX IF EXISTS public.reservation_requests_trial_share;

ALTER TABLE public.reservation_requests
  DROP COLUMN IF EXISTS trial_share_id,
  DROP COLUMN IF EXISTS hold_until,
  DROP COLUMN IF EXISTS source;

DROP FUNCTION IF EXISTS public.sc_trial_open(text, boolean);

DROP TABLE IF EXISTS public.trial_shares;  -- drops its own indexes and constraints

COMMIT;
