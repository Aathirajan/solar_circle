-- ============================================================================
-- seed_expo_demo.sql — expo demo fixture (PREVIEW ONLY, never production)
-- Run by the operator in the preview dashboard SQL editor AFTER a backup.
-- Preview ref: sdqviulivyswrasldkgs. NEVER run against production.
--
-- Steps: 1) sign in on the demo device with the demo mailbox (creates the
-- auth user); 2) copy that user's id from Dashboard > Auth > Users into
-- <DEMO_USER_ID> below; 3) pick a showcase pincode with many verified leads
-- (order by va+vb desc in pincode_stats) into <PINCODE>; 4) run this file;
-- 5) preload the CSV via /api/export?pincode=<PINCODE> on the demo device.
-- All names are FICTIONAL and labelled illustrative in the demo script.
-- ============================================================================

BEGIN;

-- 1. Dedicated demo organization (fictional).
INSERT INTO public.organizations (name, phone, gstin)
VALUES ('Demo Solar EPC — illustrative', '+91 90000 00000', NULL);

-- 2. Link the pre-created demo auth user into the demo org as owner.
UPDATE public.members
SET org_id = (SELECT id FROM public.organizations WHERE name = 'Demo Solar EPC — illustrative'),
    role = 'owner'
WHERE user_id = '<DEMO_USER_ID>';

-- 3. One shared seat on the showcase pincode, priced from the pincode itself.
INSERT INTO public.subscriptions (org_id, pincode, seat, price_monthly, status)
SELECT o.id, '<PINCODE>', 'shared', p.price_shared, 'active'
FROM public.organizations o, public.pincodes p
WHERE o.name = 'Demo Solar EPC — illustrative'
  AND p.pincode = '<PINCODE>';

COMMIT;

-- Verify (read-only): expect 1 org, 1 member link, 1 active subscription.
-- SELECT name FROM public.organizations WHERE name LIKE 'Demo Solar EPC%';
-- SELECT email, role FROM public.members WHERE org_id = (SELECT id FROM public.organizations WHERE name = 'Demo Solar EPC — illustrative');
-- SELECT pincode, seat, status FROM public.subscriptions WHERE pincode = '<PINCODE>' AND status = 'active';
