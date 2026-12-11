# REGRESSION_TEST_RESULTS

Branch `harden/p1-critical-fixes` @ baseline `1a9fb79` + working-tree fixes (uncommitted). No production data touched; no tests send email/OTP or write outside the test runner.

## Suite totals
- Before: 2 files, 12 tests (keys 4, authz-pure 8) — all passing.
- After: 6 files, 34/34 PASS (`npx vitest run`, exit 0):
  - `authz-pure.test.ts` 8/8 (unchanged, still green — no regressions in gates/validators).
  - `keys.test.ts` 4/4 (unchanged, still green).
  - `export-policy.test.ts` 7/7 NEW — quota config defaults/junk, admin allow, subscriber own-pin allow, other-org deny, missing-session deny, malformed-pin deny, quota boundary (9 ok / 10 exceeded), row-cap clamp (oversize/NaN/undefined).
  - `membership.test.ts` 6/6 NEW — unlinked (null/undefined) link, same-org no-op, cross-org needs-transfer, transfer ok/same-org/invalid + injection-shaped ids.
  - `seat-identity.test.ts` 3/3 NEW — 23505 structural detection, non-23505/null/string rejection, pre-check sanity.
  - `rate-limit.test.ts` 6/6 NEW — last-entry trust, spoofed-chain ignored, x-real-ip fallback, unknown on garbage, IPv6, quota boundary.

## Per-fix targeted runs (all exit 0, all before proceeding)
- FIX 1: export-policy 7/7 + `typecheck` PASS.
- FIX 2: membership 6/6 + authz-pure 8/8 + `typecheck` PASS.
- FIX 3: seat-identity 3/3 + membership 6/6 + export-policy 7/7 + `typecheck` PASS.
- FIX 4: rate-limit 6/6 + `typecheck` PASS.
- FIX 5: full suite 34/34 + `typecheck` PASS + `npm run build` PASS + `npm audit --audit-level=critical --omit=dev` PASS (exit 0; full audit: 2 moderate + 1 high + 2 critical, all breaking-major fixes, documented in ci.yml).

## Not run (explicitly out of scope)
- Live DB/OTP/redirect checks (read-only LIVE_ENVIRONMENT_STATUS covers state; no sends executed).
- E2E/browser (no harness configured); route/action DB paths verified by build + unit coverage of every new branch predicate.
