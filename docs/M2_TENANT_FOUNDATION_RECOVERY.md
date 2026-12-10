# M2 Tenant Foundation Recovery Report — READ-ONLY, no DB contacted

## 1. Verdict up front

**Partially recoverable.** Exact column lists and types for all four tables are recovered from committed history. **No versioned PRIMARY KEYs, defaults, FOREIGN KEYs, indexes (other than 08/09's own), table GRANTs, or RLS policies for these four tables exist anywhere in any branch, commit, stash, Prisma schema, or archived file.** Those must be supplied by explicit operator decisions (options in §5) — inventing them silently is out of scope and was not done.

## 2. What was searched (all read-only, no DB contact)

- Branches (5): `harden/p1-critical-fixes` (worktree), `master`, `phase0`, `origin/master`, `origin/phase0`. No stash entries.
- History (15 commits, `git rev-list --all`): full-text `git grep` for every `CREATE TABLE` across all revisions and `*.sql` paths.
- Every SQL file ever committed (10 total): `01_schema.sql`, `03_pipeline.sql`, `04_schedule.sql`, `05_verifications.sql`, `06_rate_limits.sql`, `07_schema_snapshot.sql`, `08_platform_auth_foundation.sql`, `drafts/08_authz_foundation.draft.sql`, `verify/08_rls_matrix.sql`, `verify/08_verify_foundation.sql`.
- ORM schemas: none exist (no `*.prisma`, drizzle, kysely, or `migrations/` anywhere).
- Result: the ONLY in-repo definitions of the four tenant tables are the columns-and-types snapshots in `07_schema_snapshot.sql`, which states on its face that PKs, FKs, defaults, triggers and policies are NOT captured.

## 3. Recovered facts (with exact sources)

### 3a. Exact columns and types (from `07_schema_snapshot.sql`)

- `members` (`:75-81`): `user_id uuid`, `org_id uuid`, `email text`, `role text`, `created_at timestamptz`.
- `reservation_requests` (`:99-111`): `id uuid`, `pincode text`, `seat text`, `company text`, `contact_name text`, `phone text`, `email text`, `message text`, `user_id uuid`, `status text`, `created_at timestamptz`.
- `organizations` (`:133-139`): `id uuid`, `name text`, `phone text`, `gstin text`, `created_at timestamptz`.
- `subscriptions` (`:178-188`): `id uuid`, `org_id uuid`, `pincode text`, `seat text`, `price_monthly integer`, `status text`, `starts_on date`, `ends_on date`, `created_at timestamptz`.

### 3b. What 08 requires (from `08_platform_auth_foundation.sql`, read-only)

- Tables must already exist (`:44-53`, one existence gate per table).
- Roles limited to owner/admin/buyer: `members_role_check` (`:101`); separation invariant `members_platform_separation_check` (`:108-111`).
- `members.user_id` uniqueness via constraint OR covering unique index (`:130-154`).
- Helpers `is_org_member(uuid)` (`:161`), `has_org_role(uuid, text[])` (`:169`), granted EXECUTE to `authenticated, service_role` (`:179-180`).
- RLS enabled on the four tables plus `audit_log` (`:198-208`); exactly four SELECT-only `TO authenticated` policies with no `USING (true)` and no anon policies: `organizations_member_read` (`:221-223`, `USING (is_org_member(id))`), `members_org_read` (`:226-228`), `subscriptions_org_read` (`:231-233`), `reservation_requests_owner_read` (`:240-242`, `USING (user_id = auth.uid())`).
- `audit_log` created by 08 itself (`:189`) with `audit_log_org_time` index (`:199`). 08 creates NO tenant tables, adds NO tenant FKs/indexes except `members_user_id_unique`, and grants NO table privileges.

### 3c. What 09 requires (from `supabase/sql/09_crm_foundation.sql`, read-only)

- Preconditions (`:41-96`): the four tables exist; `organizations.id` has a unique single-column index; `msme_leads.lead_id` is bigint+unique; no duplicate `members.user_id`; `members.user_id` already unique ("apply 08 first"); legacy tables without `archived_at` abort the run.
- 09 creates its own org-scoped FKs (`org_id` RESTRICT, plus `facility_lead_id → msme_leads`, `opportunity/contact` links) and its own RLS policies/grants; it needs no tenant PKs beyond the `organizations.id` uniqueness above.

### 3d. What 12 + the app require (read-only)

- `members.email` (12's actor-attribution SELECTs; present in snapshot).
- `app_leads` view and `audit_log` (00 and 08 respectively, already versioned).
- App code paths reference only columns present in §3a (verified per call site: `app/account/actions.ts:29-39`, `app/account/page.tsx:12-14`, `app/admin/actions.ts:11-99`, `app/p/[pincode]/actions.ts:56`, `app/onboarding/actions.ts:28-40`, `lib/authz.ts:37`, `lib/viewer.ts:56-125`, `app/crm/_components/activity/AssignLeadForm.tsx:35-36`). Notable: inserts omit `id` (`organizations`, `subscriptions`, `reservation_requests`) and `created_at` everywhere, so those columns REQUIRE database defaults in any rebuild — the sole defaults 07 cannot confirm.
- Draft `08_authz_foundation.draft.sql` contains only `audit_log` DDL (`:16-24`); no tenant-table definitions.

## 4. Dependency and cycle analysis

No dependency cycles are possible: no versioned SQL anywhere declares an outgoing FK from any of the four tables, and every FK touching them (09's `org_id` RESTRICT links) points INTO `organizations` and is created by 09 itself. Required order is therefore linear: corpus (01) → tenant base tables (to be versioned) → 08 (constraints/helpers/RLS/policies) → 09 (FKs + CRM tables) → 09c → 10/11/12. `subscriptions.pincode → pincodes.pincode` exists only as application convention today, not as a declared FK — whether to declare it is a §5 decision.

## 5. Genuinely missing (cannot be recovered from the repo) + decision options

For each: what is missing, why it matters, and the options. No option has been applied.

1. **Primary keys + `id`/`created_at` defaults.** App inserts omit them, so they must default server-side (almost certainly `gen_random_uuid()` + `now()`, matching 09's own convention — but that is inference, not recovery). Options: (A) adopt `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `created_at timestamptz DEFAULT now()` (requires pgcrypto, already a Batch-0 item); (B) recover the exact definitions from the live preview catalog read-only (same method as 00, needs dashboard access).
2. **`organizations.id` uniqueness.** 09 preconditions demand a unique single-column index; the PK from option 1 satisfies it. No separate decision needed once PKs exist.
3. **Foreign keys between tenant tables and to `pincodes`.** Never versioned; 08/09/12 function without them. Options: (A) declare none (preserve exact current behavior — recommended for the disposable drill); (B) add `subscriptions.org_id/members.org_id → organizations(id)`, `subscriptions.pincode → pincodes(pincode)` RESTRICT (safer long-term, but stricter than anything proven to run).
4. **Additional indexes.** None required by 08/09/12 (their lookups are `user_id`/`org_id`/`email`-based; `members_user_id_unique` comes from 08 or 10). Options: (A) none beyond PKs (recommended); (B) add `(org_id)` btree indexes per table for the list pages.
5. **Table-level GRANTs.** 08 grants only function EXECUTE; 09's policies are `TO authenticated` but policies alone do not confer table access. Live preview grants are dashboard-managed and were never contacted. Options: (A) `GRANT SELECT ON <4 tables> TO authenticated` + `GRANT ALL ON <4 tables> TO service_role`, no anon grants (mirrors the "no anon policies" design; RLS still enforced for authenticated); (B) recover exact live grants read-only first.
6. **RLS enablement.** 08 runs `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` itself (idempotent), so the new file must NOT touch RLS or policies — stated here so no one duplicates it.

## 6. Proposed 00b shape (NOT authored — awaiting approval)

`supabase/sql/00b_tenant_tables.sql`, applied after corpus (01) and before 08: four `CREATE TABLE IF NOT EXISTS` statements using EXACTLY the §3a columns/types, plus ONLY what §5 decides (recommended: PK + `gen_random_uuid()`/`now()` defaults). Explicitly out: RLS/policies (08 owns them), grants per §5 decision, FKs unless option B is chosen. `09b/09_verify/09_rollback` need no changes (09's preconditions are satisfied by PKs + 08).

## 7. Blockers and next action

- **B1 (S1) stays red** until tenant tables exist on the disposable project — unchanged status, now with the exact gap closed to six binary decisions above.
- Recommended path: approve §6 shape (options A throughout except §5.5-A), I author `00b_tenant_tables.sql` + a matching rollback + verify queries, then Batch 1 → 00 → 00b → 08 proceeds.
- Standing constraints honored: no database contacted, no invented definitions applied, P1/expo work and frozen 09 files untouched, nothing committed.

## 8. Disposition (post-approval)

Operator approved all option-A decisions with no anon grants. Authored, unapplied: supabase/sql/00b_tenant_tables.sql, supabase/sql/00b_rollback.sql, supabase/verify/00b_verify_tenant_tables.sql. B1 remains red pending disposable-project S1 execution. No database contacted; frozen files untouched; nothing committed.
