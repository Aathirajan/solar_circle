# EXPO_RELEASE_SIGNOFF — independent QA, read-only

Date (UTC): 2026-12-07. Repo `F:\solar_claude`.
Commit: `1a9fb795bd1f889e4d26e3b29107217b2adeddaa` (branch `harden/p1-critical-fixes`; HEAD == phase0 baseline `1a9fb79`, all P1 fixes present as UNCOMMITTED working-tree changes — nothing committed, nothing deployed, nothing pushed).
Package version: 0.1.0 (Next.js 15.5.29). Deployment version: NO deployment exists or was verified — no production URL in repo/docs (Vercel link unverified); smoke tests below ran against the LOCAL production build (`next start`, localhost:3100, preview-backed). No database writes, no OTP sent, no config changed.

## Gate results (exact commands, this session)
- `npm run typecheck` → PASS (exit 0).
- `npm test` → PASS (6 files, 34/34).
- `npm run build` → PASS (all routes incl. `/api/export`).
- `npm audit --audit-level=critical --omit=dev` → PASS (exit 0). Full audit: 2 moderate + 1 high + 2 critical, every fix a breaking major (next 16 / vitest downgrade) — accepted per CI exception policy, not resolved.

## Check results (local prod build + preview, read-only GETs)
- Discovery (`/`, 200, hero + Explorer render): PASS.
- Search and filters (client interaction, no browser harness): NOT TESTED (code-verified only).
- Pincode pages (`/p/635109` Hosur showcase, 200, aggregates + locked table): PASS.
- Facility intelligence (`/leads/78` anon): PASS — generic "This lead is locked" + `noindex`; enterprise name/address confirmed ABSENT (only benign `/p/641006#reserve` CTA link). Authed detail view: NOT TESTED (no session minted).
- Authentication (`/login` renders; OTP send deliberately never attempted): PASS (page) / NOT TESTED (delivery).
- EPC dashboard (`/account` anon): PASS — zero account data, meta-refresh to `/login`.
- Subscription authorization: PASS — anon export 403 (`not subscribed to this pincode`), locked pincode/lead pages, anon REST probes return no tenant rows while `pincode_stats` stays public by design.
- CSV export: PASS unauthenticated (403 JSON, no internals); authorized + quota path NOT TESTED live (unit-tested only).
- Admin access (`/admin` anon): PASS — no triage content, redirected away from admin. Admin mutations: NOT TESTED live.
- Tenant isolation: PASS (evidence above; service-role bypass is by design, app gates hold on every probed surface).
- Mobile responsiveness: NOT TESTED live (no browser); breakpoints 900/600px in code only.
- Error handling: PASS (locked/empty/loading states observed; export 403/500 envelopes; fail-closed throttle in code).
- Actual production URL: BLOCKED — no production deployment URL exists anywhere in repo/docs; nothing was probed. Production DB untouched.

## Decisions
1. EXPO DEMO: CONDITIONAL GO — scoped script only ([EXPO_DEMO_GUIDE.md](EXPO_DEMO_GUIDE.md)), with pre-authed seeded session, preloaded CSV, offline-map caption, and zero live OTP / pipeline refresh / lead writes. Any of those missing → NO-GO.
2. PRODUCTION ONBOARDING: NO-GO — fixes uncommitted on a feature branch; 08/09/10/11 migrations unapplied; `app_leads`/`pincode_stats` DDL unversioned; live OTP/redirects unverified.
3. FULL PRODUCTION SECURITY: NO-GO — isolation still app-layer-only (08 not applied); seat/rate races only fully closed when 10/11 land; audit exceptions (postcss HIGH, dev tinypool CRITICALs) still open.

An expo demo that goes well changes none of the above: do not confuse it with production readiness.
