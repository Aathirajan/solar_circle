-- ============================================================================
-- 20_upi_payments.sql: run after 19. Safe to re-run. Additive: one table, one
-- function. Undo with 20_rollback.
--  - upi_payments: a customer says "I paid", with the 12-digit UPI reference.
--    It opens nothing by itself.
--  - sc_approve_upi: an admin has seen the money in the bank. Marks the payment
--    approved and adds one month to the seat, both or neither.
-- Closed to browsers: only the server (service_role) can read or write.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.upi_payments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  pincode     text NOT NULL,
  seat        text NOT NULL CHECK (seat IN ('exclusive','shared')),
  amount_inr  integer NOT NULL CHECK (amount_inr > 0),
  utr         text NOT NULL CHECK (utr ~ '^[0-9]{12}$'),
  paid_by     text,
  status      text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text
);
-- One UPI reference pays once. A rejected one can be sent again after a typing mistake.
CREATE UNIQUE INDEX IF NOT EXISTS upi_payments_utr ON public.upi_payments (utr) WHERE status <> 'rejected';
-- One payment waiting per company and pincode.
CREATE UNIQUE INDEX IF NOT EXISTS upi_payments_waiting ON public.upi_payments (org_id, pincode) WHERE status = 'submitted';

ALTER TABLE public.upi_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.upi_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.upi_payments TO service_role;

CREATE OR REPLACE FUNCTION public.sc_approve_upi(p_id uuid, p_by text)
RETURNS date LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  pay   public.upi_payments;
  sub   public.subscriptions;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  until date;
BEGIN
  SELECT * INTO pay FROM public.upi_payments WHERE id = p_id FOR UPDATE;
  IF pay.id IS NULL OR pay.status <> 'submitted' THEN RAISE EXCEPTION 'this payment was already handled'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('seat:' || pay.pincode));
  UPDATE public.subscriptions SET status = 'ended' WHERE pincode = pay.pincode AND status = 'active' AND ends_on < today;

  SELECT * INTO sub FROM public.subscriptions
   WHERE org_id = pay.org_id AND pincode = pay.pincode AND status = 'active' FOR UPDATE;
  IF sub.id IS NOT NULL THEN
    -- Renewal, or a trial turning paid: the month starts after the days they still have.
    until := (sub.ends_on + interval '1 month')::date;
    UPDATE public.subscriptions SET ends_on = until, price_monthly = pay.amount_inr WHERE id = sub.id;
  ELSE
    IF EXISTS (SELECT 1 FROM public.subscriptions WHERE pincode = pay.pincode AND status = 'active'
                AND (seat = 'exclusive' OR pay.seat = 'exclusive'))
       OR (SELECT count(*) FROM public.subscriptions WHERE pincode = pay.pincode AND status = 'active') >= 3 THEN
      RAISE EXCEPTION 'no seat is free on % any more', pay.pincode;
    END IF;
    until := (today + interval '1 month')::date;
    INSERT INTO public.subscriptions (org_id, pincode, seat, price_monthly, starts_on, ends_on)
    VALUES (pay.org_id, pay.pincode, pay.seat, pay.amount_inr, today, until);
  END IF;
  UPDATE public.upi_payments SET status = 'approved', reviewed_at = now(), reviewed_by = p_by WHERE id = p_id;
  RETURN until;
END $$;
REVOKE ALL ON FUNCTION public.sc_approve_upi(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sc_approve_upi(uuid, text) TO service_role;

COMMIT;
