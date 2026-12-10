# APPLICATION_HARDENING_REPORT (P1: CB-04..CB-08)

Branch: `harden/p1-critical-fixes` from baseline `1a9fb79` (phase0). No commits made; no deploys. All four pre-existing untracked CRM paths preserved untouched (`supabase/review/`, `supabase/sql/09_crm_foundation.sql`, `supabase/sql/09_crm_rollback.sql`, `supabase/verify/09_verify_crm.sql`). No production writes, migrations, or config changes — new SQL files are AUTHORED, NOT APPLIED.

## FIX 1 — Export API rate limiting (CB-04): DONE, tests pass
- File: [route.ts](app/api/export/route.ts); policy: [export-policy.ts](lib/export-policy.ts).
- Per-user daily quota (`EXPORT_DAILY_QUOTA`, default 10) keyed by user id in the existing `rate_limits` table; subscriber gate kept (`exportAuthDecision`: signed-in + well-formed pin + own seat or admin — cross-org impossible, no org id trusted); hard row cap (`EXPORT_MAX_ROWS`, default 2000, clamped); `audit('export.csv')` per export and `audit('export.quota_exceeded')` per denied attempt (best-effort, safe when table absent); 429 on quota breach; 403 unchanged for unauthorized; 500 generic without DB internals.
- Verify: `lib/__tests__/export-policy.test.ts` 7/7 (auth/cross-org/missing-session/quota/row-cap).

## FIX 2 — Membership protection (CB-06): DONE, tests pass
- File: [actions.ts](app/admin/actions.ts) + `memberLinkDecision`/`transferDecision` in [authz-pure.ts](lib/authz-pure.ts) (re-exported via [authz.ts](lib/authz.ts)).
- `addMember` refuses linked-to-other-org users loudly (throws, no silent move); same-org relink is an audited no-op; unlinked/invite flow unchanged; owner/admin boundaries unchanged (platform-admin gate kept).
- New explicit `transferMember` action: requires member's current org == source, records `from <source> to <dest>` in audit detail with `orgId` = destination.
- Verify: `lib/__tests__/membership.test.ts` 6/6 (unlinked/linked/same-org/transfer/invalid).

## FIX 3 — Seat concurrency (CB-07): DONE, tests pass; migration prepared, NOT applied
- Schema check: `07_schema_snapshot.sql` shows no unique constraints on `subscriptions`/`members`; code NOTE in `viewer.ts` agreed. Assumed nothing — verified.
- [actions.ts](app/admin/actions.ts): keeps `seatGrantDecision` pre-check; insert errors handled — 23505 → re-read, idempotent success if row active (audited), else loud conflict error; other errors logged + generic throw (no longer silent).
- [viewer.ts](lib/viewer.ts): first-login insert catches 23505 → re-selects winner's row; other errors propagate to existing fail-closed viewer.
- New `supabase/sql/10_seat_identity.sql` (AUTHORED, NOT APPLIED, preview-first gates): partial uniques `subscriptions_org_pin_active_unique`, `subscriptions_exclusive_pin_unique`, `members_user_id_unique`. Full atomicity lands when applied; app is safe with and without it.
- Verify: `lib/__tests__/seat-identity.test.ts` 3/3 (`isUniqueViolation` structural, no message sniffing).

## FIX 4 — Reservation throttling (CB-05): DONE, tests pass; RPC prepared, NOT applied
- New [rate-limit.ts](lib/rate-limit.ts): `trustedClientIp` takes the LAST `x-forwarded-for` entry (platform-appended) instead of the spoofable first; validates shape; `x-real-ip` fallback; `unknown` otherwise.
- [actions.ts](app/p/%5Bpincode%5D/actions.ts): `hitLimit` tries atomic RPC `sc_rate_limit_hit` first, falls back to legacy RMW only when the function is missing (PGRST202); every limiter outage fails CLOSED with a safe user-facing message + loud log (no silent fail-open).
- New `supabase/sql/11_rate_limit_rpc.sql` (AUTHORED, NOT APPLIED): single-statement upsert-and-test, `service_role` only.
- Residual risk: legacy RMW race persists until 11 is applied; CAPTCHA/suspension noted as follow-up, no provider configured.
- Verify: `lib/__tests__/rate-limit.test.ts` 6/6 (spoofed-chain, fallback, garbage, IPv6, boundary).

## FIX 5 — CI (CB-08): DONE
- [ci.yml](.github/workflows/ci.yml): `npm ci` + `typecheck` + `npm test` + `build` + `npm audit --audit-level=critical --omit=dev` with in-file exception policy (prod postcss HIGH needs next-16 major; dev tinypool CRITICALs never ship; revisit on upgrades). No lint step — no eslint config exists and none was introduced.
- Audit baseline verified: prod-critical gate passes (exit 0); full audit shows 2 moderate + 1 high + 2 critical, all requiring breaking majors.

## Verification (this session, exact commands)
- `npx vitest run` → 6 files, 34/34 PASS (was 12).
- `npm run typecheck` → PASS after every fix.
- `npm run build` → PASS (all routes incl. `/api/export`).
- `git diff --stat` → 7 files, +192/−37; secret scan of diff → clean; all untracked CRM paths intact.
