# PRODUCTION_AUDIT (overall; details in sibling files)

- Branch `phase0` @ `1a9fb79`; 4 untracked CRM files; no source modified in audit.
- Stack: Next.js 15.5.29 + React 19.2.9 + Supabase SSR 0.12.7 + MapLibre v5 + TS 5.7.3 + Vitest 3.2.4. Scripts: dev/build/start/typecheck/test. CI: `npm ci + typecheck + build` only ([ci.yml](.github/workflows/ci.yml:1)).
- Checks this session: `npm run typecheck` PASS; `npx vitest run` 12/12 PASS. `next build` not run (long); `npm audit` not run; no eslint config.
- Readiness: **72% scoped expo path** (discovery → pincode → reserve → admin triage → CSV); **~50% whole product** (7 Working / 6 Partial / 3 NotImplemented of 16 workflows).
- Counts: **P0 x3, P1 x6, P2 x8, P3 x5** (22 total; see [CRITICAL_BUGS.md](CRITICAL_BUGS.md)).
- 5 biggest risks: (1) app-layer-only isolation; (2) unreproducible DB; (3) unverified live auth/DB state; (4) unthrottled export + weak reserve throttle; (5) silent cross-org move + seat/registration races.
- 5 fastest fixes: export throttle; addMember guard + seat atomicity; CI test step + recorded build/audit; demo kit (seeded user, pre-authed session, offline banner, preloaded CSV); a11y/form polish batch.
- Deploy: Vercel per README (no vercel.json/Dockerfile); backend Supabase. Vercel-connected state unverified.
- Verdict: **NOT production-ready.** Safe for scoped expo demo only after CB-01..CB-03 confirmed and demo kit built. Execution order: (1) confirm live DB/auth; (2) export throttle + member/seat guards; (3) version missing SQL; (4) CI+build+audit; (5) demo kit + map hardening; (6) UX polish; (7) scope decision on CRM 09.
