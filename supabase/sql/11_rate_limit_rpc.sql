-- ============================================================================
-- 11_rate_limit_rpc.sql — atomic reservation-throttle increment
-- Status: AUTHORED, NOT APPLIED. Preview-first; never against production.
-- Run ONLY against preview ref sdqviulivyswrasldkgs. Never against production
-- ref ocxlnsubntsrmexxpqwr.
--
-- APPLY GATES: 06_rate_limits.sql applied; preview project verified;
-- production backup verified.
--
-- DESIGN: a single-statement upsert-and-test replaces the application's
-- read-modify-write throttle, so concurrent reservations cannot both slip
-- under the counter. Granted to service_role only (03_pipeline.sql
-- precedent); the app keeps a legacy RMW fallback until this is applied,
-- then the RPC path takes over automatically.
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'rate_limits') THEN
    RAISE EXCEPTION 'public.rate_limits is absent: apply 06_rate_limits.sql first';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sc_rate_limit_hit(p_ip text, p_day date, p_max integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.rate_limits (ip, day, count)
  VALUES (p_ip, p_day, 1)
  ON CONFLICT (ip, day)
  DO UPDATE SET count = public.rate_limits.count + 1
  RETURNING public.rate_limits.count INTO v_count;
  RETURN v_count <= p_max;
END;
$$;

REVOKE ALL ON FUNCTION public.sc_rate_limit_hit(text, date, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sc_rate_limit_hit(text, date, integer) TO service_role;

COMMIT;
