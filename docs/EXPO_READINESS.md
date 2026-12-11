# EXPO_READINESS (demo script guardrails)

## Safe to demo (seeded subscriber, pre-authed, online)
1. Home hero + Explorer search/tier/city filters + map/list ([page.tsx](app/page.tsx:14), [Explorer.tsx](components/Explorer.tsx:29)).
2. Pincode aggregates/prices/methodology ([page.tsx](app/p/%5Bpincode%5D/page.tsx:47)).
3. Locked-lead StatusPage sign-in/reserve CTAs ([page.tsx](app/p/%5Bpincode%5D/page.tsx:80)); signed-out reserve with honeypot ([ReserveForm.tsx](components/ReserveForm.tsx:9)).
4. Seeded lead/roof/solar panels + verify links ([page.tsx](app/leads/%5Bid%5D/page.tsx:63)).
5. `/account` seats/requests/team + CSV anchor ([page.tsx](app/account/page.tsx:12)); admin triage + pipeline display ([page.tsx](app/admin/page.tsx:15)).
6. Loading/empty/error states ([loading.tsx](app/loading.tsx:1), [error.tsx](app/error.tsx:4), [not-found.tsx](app/not-found.tsx:3)).

## Must NOT demo
Live OTP on stage (needs inbox, [page.tsx](app/login/page.tsx:18)); admin Refresh/Enqueue (async invisible, [pipeline-actions.ts](app/admin/pipeline-actions.ts:12)); map on offline/projector network ([MapView.tsx](components/MapView.tsx:9)); lead create/edit/delete, WhatsApp, qualify/stage change, project convert/manage, proposal docs, sizing calculator, org edit/member-remove/role-change, system settings beyond pipeline caps.

## UX gaps to hide or fix (P2/P3)
- UX-01 [P2] Map stale-points/no-refit, mouse-only popups/pins ([MapView.tsx](components/MapView.tsx:34)): use list links, preloaded view; add stale-point guard + loading text.
- UX-02 [P2] Verify radios no fieldset/small target ([page.tsx](app/leads/%5Bid%5D/page.tsx:95)); onboarding phone/GSTIN unvalidated ([page.tsx](app/onboarding/page.tsx:20)); Bronze tier unstyled ([globals.css](app/globals.css:47)).
- UX-03 [P3] No skip link, color-mix degrade, bare map placeholders, PinMap pointer-no-href.
- Reserve validates + `role=alert` errors ([actions.ts](app/p/%5Bpincode%5D/actions.ts:29)); satellite-without-key is clean placeholder ([Satellite.tsx](components/Satellite.tsx:12)).

## Demo kit (do before doors)
Seeded subscriber user + pre-authed session; preloaded CSV; offline map-failure banner; avoid live pipeline refresh; test airplane-mode walkthrough.
