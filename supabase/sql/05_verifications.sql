-- Manual EPC verification: a subscriber opens the current map in their own account,
-- looks at the roof, and records whether it already has solar panels.
-- Advisory only: it never rewrites visual_reviews; admins triage it from the lead page.
create table if not exists public.lead_verifications (
  id                 bigserial primary key,
  lead_id            bigint not null references public.msme_leads(lead_id) on delete cascade,
  roof_id            integer references public.roofs(roof_id) on delete set null,
  verdict            text not null check (verdict in ('has_solar', 'no_solar', 'unclear')),
  imagery_seen_on    text,                 -- YYYY-MM the checker saw on the live map, if shown
  map_link           text,                 -- the current-map URL they opened, if they pasted one
  note               text,
  checked_by_email   text,
  checked_by_org     text,
  created_at         timestamptz default now()
);
create index if not exists lead_verifications_lead on public.lead_verifications(lead_id, created_at desc);

alter table public.lead_verifications enable row level security;
