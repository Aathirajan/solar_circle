-- ============================================================================
-- 11_rollback.sql — MANUAL-ONLY rollback for 11_rate_limit_rpc.sql.
-- Disposable isolated project only; never shared preview or production.
-- Safe: drops one function; the legacy read-modify-write app path resumes.
-- ============================================================================

REVOKE ALL ON FUNCTION public.sc_rate_limit_hit(text, date, integer)
  FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.sc_rate_limit_hit(text, date, integer);
