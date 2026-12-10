# M2 Rollback Runbook (disposable project ONLY — never preview/production)

## Order (reverse of apply)

1. `supabase/sql/12_rollback.sql` — drops the seven 12-only functions; re-deploys the three 09 RPCs by **re-applying `supabase/sql/09_crm_foundation.sql`** (idempotent; required since the file carries `BEGIN/COMMIT` — run it as its own step, never nested); restores table/function ownership to postgres; restores 09 EXECUTE grants; drops `crm_owner` only if it owns nothing. Then re-run `09_verify_crm.sql` — full pass expected (including §7–§9 invoker state).
2. `supabase/sql/11_rollback.sql` — drops `sc_rate_limit_hit` (legacy throttling resumes; reserves fail closed only if the table is also gone, which it is not).
3. `supabase/sql/10_rollback.sql` — drops the three partial unique indexes. Note: if the 08 `members_user_id_unique` constraint (not this file's index) exists under the same name, verify which object is dropped; re-run 08 verification after.
4. `supabase/sql/09c_rollback.sql` — drops `crm_activities.archived_at` (column holds only NULLs on fresh builds; archived flags set before rollback are lost with the column).
5. `supabase/sql/09_crm_rollback.sql` — drops 5 policies, 3 functions, 5 tables (reverse dependency order). Audit rows survive (text targets, not FKs).
6. `supabase/sql/08_rollback.sql` — drops policies/helpers/indexes/constraints, then `audit_log` (**irreversible: export first**).
7. `supabase/sql/00_rollback.sql` — drops refresh function, index, matview, plain view. **NEVER run on preview/production** (objects there pre-date the migration).

## Rollback verification

After each step, re-run the corresponding forward verifier (`09_verify`, `12_verify`, `00_verify`) and record which checks flip from TRUE to expected-absent. Any unexpected FALSE stops the drill.

## Known limitations

- `12_rollback.sql` §2 requires the operator to re-apply the 09 file (deterministic, versioned) rather than inlining bodies — by design, single source of truth.
- 08 rollback does not restore the dashboard-era `members_role_check` (documents the gap; record actual pre-apply definition at drill time if strict reversibility is needed).
- Rollback has never been executed (no database connection) — the drill itself is the S1 gate.
