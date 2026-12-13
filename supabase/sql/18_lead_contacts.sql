-- 18: Several phone numbers and emails per lead, each with where it was published.
-- Additive only: one new table. Nothing existing is changed. Preview (sdqviulivyswrasldkgs) first.
-- Never store Google Maps phone numbers here: Google's terms allow only the place_id to be kept (see lib/place-contact-pure.ts).
-- RLS is on with no policies: only the service role reads it. Keep it out of buyer exports, like supabase/sql/15.

begin;

create table if not exists public.lead_contacts (
  id          bigserial primary key,
  lead_id     bigint not null references public.msme_leads(lead_id) on delete cascade,
  kind        text not null check (kind in ('phone', 'email')),
  value       text not null,                        -- phones as +91XXXXXXXXXX, emails lower case
  phone_type  text check (phone_type in ('mobile', 'landline', 'whatsapp')),
  source      text not null check (source in ('website', 'directory')),
  source_url  text not null,                        -- the page it was read from
  match       text not null check (match in ('confirmed', 'possible')),
  rank        smallint not null default 0,          -- 0 = show first
  checked_on  date not null default current_date,
  unique (lead_id, kind, value)
);

alter table public.lead_contacts enable row level security;
revoke all on public.lead_contacts from public, anon, authenticated;
revoke all on sequence public.lead_contacts_id_seq from public, anon, authenticated;
grant select, insert, update, delete on public.lead_contacts to service_role;
grant usage, select on sequence public.lead_contacts_id_seq to service_role;

commit;
