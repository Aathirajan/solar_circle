# Supabase side

Everything here is already applied to the project "solar circle" (ocxlnsubntsrmexxpqwr); the files are kept for reference and for rebuilding a fresh project.

- `sql/01_schema.sql` – data tables and views (leads, roofs, MCA, estates, Google checks, Solar, imagery, reviews)
- `sql/05_verifications.sql` – manual EPC roof checks (apply in the dashboard; the lead page degrades gracefully without it)
- `sql/06_rate_limits.sql` – throttle table for the public reservation form (same: apply in the dashboard)
- `sql/07_schema_snapshot.sql` – columns/types of the dashboard-created app tables, introspected from the live project (no keys/defaults/policies; tighten those in the dashboard)
- App tables (organizations, members, subscriptions, reservation_requests, pincode_stats, app_leads) were applied as migrations `app_accounts_subscriptions_stats` and `app_leads_view_and_refresh_fn`
- `sql/03_pipeline.sql` – the pipeline as SQL stages, the queue and the free-tier guard
- `sql/04_schedule.sql` – pg_cron: wake the worker every minute while jobs wait; queue due pincodes nightly
- `functions/pipeline-worker` – Edge Function that runs jobs (Udyam, Google Places, Google Solar), deployed with JWT verification off; it checks an `x-worker-token` header against `pipeline_settings.worker_token`

## Applied state by project

The statement at the top covers the files listed above, on production. It does not cover `08`–`13`, and production's state for those has not been verified. Preview and production schemas are not assumed to match.

There is no migration ledger: no `supabase/migrations` folder, no CLI link, and no `supabase_migrations` schema on preview. Files in `sql/` are applied by hand (dashboard or `psql`), so the record below is the only tracking.

Preview `sdqviulivyswrasldkgs`, from the catalog inspection on 2026-12-08:

- Present: `08_platform_auth_foundation` and `13_expo_trials` (applied 2026-12-08 as one manual transaction; do not rerun; the `trial_shares` service_role REVOKE was applied separately the same day). `06_rate_limits` is also present.
- Applied 2026-12-12 in one transaction, both verify files passing: `09`, `09c`, `11b`, `12`, `16`.
- Not found: `05`, `09b`, `10`, `11`.

### CRM and proposals

On preview; not on production. Run in this order, as `postgres`, on a database that has `08`:

1. `09_crm_foundation`: CRM tables and RLS
2. `09c_crm_activities_archived`
3. `11b_personal_workspaces`: gives each person without a company a private workspace, so the CRM works for them too
4. `12_crm_mutations`: the only write path into the CRM; creates the `crm_owner` role
5. `16_deals_brand_proposals`: deal value, completing follow-ups, brand kits, proposals (undo with `16_rollback`)
6. `18_lead_contacts`: several phones and emails per lead with their source page (undo with `18_rollback`). Applied to preview 2026-12-13 and loaded for Sivakasi.
7. `19_solar_sales`: call results, interest, electricity bill, site details and dated steps to commissioning (undo with `19_rollback`, which deletes them). Applied to preview 2026-12-13. Must be applied before the app code that reads it is deployed. Check with `verify/19_solar_sales.sql`, which rolls itself back.
8. `20_upi_payments`: UPI references customers send, and the admin approval that adds a month (undo with `20_rollback`). Present on preview 2026-12-18. Without it `/pay` asks customers to call.
9. `21_member_lead_access`: members may mark their own lead lost, and `crm_add_lead_contact` adds and links a contact in one step (undo with `21_rollback`). Applied to preview 2026-12-16. Must be applied before the app code that uses it is deployed: without it, changing a status to Interested fails. Check with `verify/21_member_lead_access.sql`, which rolls itself back.

`17_public_access_hardening` is written but **not applied anywhere**. It stops the public API from serving `pincode_stats` (which holds list prices) and removes unused table grants; undo with `17_rollback`.

`10` and `11` are not needed. Then run `verify/12_verify_crm.sql` (every row `t`) and `verify/16_personal_crm_workflow.sql` (walks the whole workflow and rolls itself back).

Check `verify/13_verify_trials.sql` sections 1–3 after any change to 13's objects.

## Pipeline

```
udyam (edge: data.gov.in) > grade > registry > estate > prelim > places (edge: Google Places) > roofs > solar (edge: Google Solar) > finalize > stats
```

Edge Function secrets needed (Dashboard > Edge Functions > Secrets): `GOOGLE_MAPS_API_KEY`, `DATA_GOV_API_KEY`.

Queue from the app (Admin > Pipeline, or "Refresh this pincode"), or in SQL: `select public.sc_enqueue('641021', 'me');`

Caps: `api_caps` holds the monthly free-tier caps; `sc_charge()` refuses calls past them, so the worker skips Google checks rather than going over. Places is 5,000 at global pricing; raise it to 35,000 in Admin if the billing account is on India pricing.
