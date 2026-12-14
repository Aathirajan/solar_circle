-- 20_rollback.sql: undo 20_upi_payments.sql. Deletes the payment records: export them first. Seats are kept.
BEGIN;
DROP FUNCTION IF EXISTS public.sc_approve_upi(uuid, text);
DROP TABLE IF EXISTS public.upi_payments;
COMMIT;
