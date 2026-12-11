# EXPO_DEMO_DATA — fictional fixture, preview only

## Accounts (preview `sdqviulivyswrasldkgs` ONLY — never production)
- Demo org: `Demo Solar EPC — illustrative` (fictional; created by [seed_expo_demo.sql](supabase/demo/seed_expo_demo.sql)).
- Demo user: expo mailbox, role `owner` in the demo org, pre-authed on the demo device the night before. No auth bypass exists or was added.
- Demo seat: one SHARED seat on the showcase pincode (highest `va+vb` in `pincode_stats`), priced from `pincodes.price_shared`.

## Seed procedure (operator, dashboard, after backup)
1. Sign in on the demo device with the demo mailbox (creates the auth user).
2. Copy the user id from Dashboard > Auth > Users.
3. Pick `<PINCODE>` (most verified leads) and fill the two placeholders in [seed_expo_demo.sql](supabase/demo/seed_expo_demo.sql).
4. Run it in the preview SQL editor; run the verify selects at the file's foot.
5. On the demo device, open `/api/export?pincode=<PINCODE>` and save the CSV (preload).

## Illustrative vs verified (say it on stage)
- VERIFIED market data: lead/company/MCA/Google panels, aggregates from the pipeline.
- ILLUSTRATIVE: the demo org/user/seat names, planning kWp/kWh until phone-checked, any spoken "example proposal" numbers.
- No production customer information is on the demo device (preview project, separate fixture).
