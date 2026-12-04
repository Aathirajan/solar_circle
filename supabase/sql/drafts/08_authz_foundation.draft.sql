-- ============================================================================
-- DRAFT ONLY — NOT APPLIED. DO NOT RUN AGAINST ANY DATABASE WITHOUT REVIEW.
-- Phase 0 migration draft 08: platform authorization foundation.
-- Prerequisites (Gate C): dashboard verification of live members/organizations
-- subscriptions schema, RLS policies, and the app_leads / pincode_stats /
-- refresh_pincode_stats() definitions. This draft must be reconciled against
-- that verification before it becomes a real migration.
-- Out of scope here (later phases): organization RLS tenant policies,
-- entitlements, CRM tables, billing, WhatsApp. No invoice or payment
-- history is created by this draft.
-- ============================================================================

-- Audit trail for sensitive operator actions (seat grants/ends, request
-- triage, cap changes). Service-role writes only, consistent with the
-- existing RLS-on-no-policies posture; reads are admin-only via app code.
create table if not exists public.audit_log (
  id          bigserial primary key,
  actor_email text,
  action      text not null,
  target      text,
  detail      text,
  created_at  timestamptz default now()
);
alter table public.audit_log enable row level security;

-- Safe membership checks for future RLS policies. SECURITY DEFINER with a
-- fixed search path so policies can call them without RLS recursion.
-- NOTE: these functions alone grant nothing; no policy references them yet,
-- so RLS behavior today is unchanged. Policies arrive in a later reviewed
-- migration, never silently.
create or replace function public.is_org_member(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
    where m.org_id = p_org_id and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(p_org_id uuid, p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
    where m.org_id = p_org_id and m.user_id = auth.uid() and m.role = p_role
  );
$$;

-- Execution rights: unlike the pipeline functions in 03_pipeline.sql (service
-- role only), these helpers MUST be callable by the authenticated role,
-- because future RLS policies evaluate as the calling user. They stay safe
-- under PUBLIC/anon callers: with no session, auth.uid() is null and both
-- return false. Revoke the blanket PUBLIC grant for hygiene, keep the two
-- roles that legitimately need them.
revoke execute on function public.is_org_member(uuid) from public;
revoke execute on function public.has_org_role(uuid, text) from public;
grant execute on function public.is_org_member(uuid) to authenticated, service_role;
grant execute on function public.has_org_role(uuid, text) to authenticated, service_role;

-- Platform guard, documented not enforced here: the existing platform admin
-- row has org_id IS NULL and role 'admin'. No migration in any phase may
-- auto-assign it to an organization, and no org-level 'admin' role value
-- may be treated as platform authority — see lib/authz.ts
-- requirePlatformAdmin(), which is the only gate until tenant RLS lands.
--
-- Review notes (draft author, reconciled against repo 01/03/05/06):
-- naming matches existing sc_-less table style (pipeline_queue, audit_log
-- reads as infrastructure, not product); no foreign keys, so no dependency
-- beyond public.members existing; RLS posture identical to current tables
-- (enabled, no policies: service-role writes only); auth.uid() is
-- schema-qualified so the empty search_path cannot hijack it; audit_log has
-- no reader function by design — admin reads go through app code gates.
