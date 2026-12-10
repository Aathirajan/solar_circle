# M2 Test Report

Final gates (post-integration, orchestrator-run): `vitest run` **118/118 PASS (14 files)** · `tsc --noEmit` clean · `next build` clean · `git diff --check` clean · frozen-09 SHA-256 hashes match the review bundle.

Earlier gates: typecheck clean, 63/63 (8 files) after Agent 5; +55 across S2–S7 agent suites and orchestrator-added convert-gate/parser coverage.

## Coverage map

| Suite | Tests | Status |
|---|---|---|
| authz-pure, keys, export-policy, membership, rate-limit, seat-identity (pre-existing) | 34 | green, untouched |
| crm-stages (transitions, buyer forward-only, won/lost gates, required fields) | new | green |
| crm-actor (session-id passthrough, fail-closed, no FormData actor) | new | green |

## Blocked / not run (require disposable DB)

- `12_verify_crm.sql`, `10_crm_rls_matrix.sql`, `11_crm_workflow.sql`, `09_verify_crm.sql`, `00_verify_dashboard_views.sql`, `08_verify_foundation.sql` — authored, statically reviewed (balanced delimiters, BEGIN…ROLLBACK with no COMMIT in test scripts), NOT executed: no database connection exists from this environment.
- Cross-tenant JWT tests, replay/concurrency drills, rollback drill — pending S1 on the disposable project.
- 09c has no dedicated unit test (single idempotent DDL statement); covered by re-running `09_verify_crm.sql` §2.

## Expo/P1 regression

No existing test file was modified; full suite green; build green. App code added is new files only (`app/crm/*`, `lib/crm-stages.ts`, 2 test files). No regressions.
