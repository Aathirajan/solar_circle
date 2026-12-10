-- ============================================================================
-- 10_rollback.sql — MANUAL-ONLY rollback for 10_seat_identity.sql.
-- Disposable isolated project only; never shared preview or production.
-- Safe: drops indexes only, no data operations.
-- ============================================================================

DROP INDEX IF EXISTS public.subscriptions_org_pin_active_unique;
DROP INDEX IF EXISTS public.subscriptions_exclusive_pin_unique;
DROP INDEX IF EXISTS public.members_user_id_unique;
