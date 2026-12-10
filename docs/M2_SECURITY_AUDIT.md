# M2 Security Audit — post-fix static review (no live DB)

## Privilege model (12, as fixed this turn) — PASS with noted residual

- `crm_owner` NOLOGIN + BYPASSRLS (superuser-applied), owns 5 tables + all 10 writer RPCs; `SET search_path=''` everywhere; no dynamic SQL; EXECUTE to service_role only.
- service_role: zero table privileges on CRM tables (REVOKE ALL incl. SELECT). Reads move to the authenticated client; RLS policies enforce per-org reads.
- `GRANT SELECT ON members, app_leads` + `USAGE,SELECT` on `audit_log_id_seq` to crm_owner: least-privilege runtime path for DEFINER reads/writes.
- Residual (accepted, documented): 09 convert/merge RPCs take no actor parameter — caller-role enforcement lives in server actions (`requireOrgRole` owner/admin). A follow-up migration adding `p_actor_user_id` to the three 09 RPCs would close it at DB level but changes frozen signatures; deferred, not silent.
- Residual (accepted): rollback restores anon `GRANT ALL` matching Supabase default baseline; RLS deny-by-default makes anon grants inert.

## Won protection — PASS (privilege boundary + detective invariant)

No forgeable flags, no trigger (withdrawn as unsound — D22). Direct writes fail with 42501; `crm_set_stage` rejects `won`; only `crm_convert_lead_to_project` writes it; invariant query (`won` without active project = 0) runs in every verify pass.

## Tenant isolation — PASS (static)

RLS SELECT-only per-org policies unchanged; service_role cannot read CRM tables; authenticated reads go through RLS; every RPC re-validates org membership post-lock with FOR UPDATE serialization; buyer scoping enforced in-RPC (self-assign on save, assigned-only writes, forward-only stages, no won/lost/convert/merge/archive).

## Findings ledger

- F1 (Agent 3, confirmed by lead): `crm_activities.archived_at` absent in authored 09 → fixed via new 09c (09 untouched). P0-class if unaddressed; now closed pending disposable drill.
- Agent 4 FAIL-1 (post-lock re-validation): FIXED in all 7 RPCs.
- Agent 4 FAIL-2 (missing runtime grants + RLS bypass): FIXED (`BYPASSRLS` + grants + verify assertions).
- Agent 6 P0 (09 grant gap pre-12): known transitional state, closed by 12; do not run production workloads between 09 and 12.
- Agent 6 rollback anon note: assessed — inert under RLS; kept with rationale.
- Agent 6 09b encoding claim: REFUTED (pure ASCII, byte-verified).
- Agent 6 ordering note: our order is 01→00; no defect.
