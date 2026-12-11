# EXPO_FINAL_CHECKLIST

## Night before (on the demo device, preview deployment)
- [ ] Run [seed_expo_demo.sql](supabase/demo/seed_expo_demo.sql) in the preview dashboard; verify selects return 1/1/1.
- [ ] Sign in with the demo mailbox; confirm `/account` shows the demo seat and `/p/<PINCODE>` shows "Subscribed" + Download CSV.
- [ ] Download `/api/export?pincode=<PINCODE>`; save as `solarcircle_<PINCODE>_PRELOADED.csv` on the desktop.
- [ ] Walk the full [EXPO_DEMO_GUIDE.md](EXPO_DEMO_GUIDE.md) once end-to-end on laptop viewport AND once at mobile width.
- [ ] Throttle network (devtools) once: confirm skeletons, offline map caption, and list-without-map flow.
- [ ] Sign out in a SECOND profile/tab: confirm the anonymous locked-state path (steps 1–9) works.
- [ ] Capture the six fallback screenshots ([list](EXPO_FAILURE_FALLBACKS.md)).
- [ ] Confirm NO production URL/keys on the device; close all dashboard tabs.

## Morning of
- [ ] Open tabs: `/`, `/p/<PINCODE>`, one non-subscribed pincode, `/account`, `/login`. Pre-authed session live.
- [ ] Preloaded CSV on desktop; screenshots folder open in background.
- [ ] Do NOT press admin Refresh; do NOT run any SQL; do NOT touch production.
- [ ] One rule: narrate, don't debug — any failure → [fallbacks](EXPO_FAILURE_FALLBACKS.md).

## Out of scope for this expo (do not demo, do not improvise)
Lead create/edit, WhatsApp intake, qualification staging, project convert/manage, proposal docs, sizing calculator, org edit/member-remove/role-change, system settings beyond pipeline caps.
