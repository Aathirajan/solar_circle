-- 15: Apollo.io company and people contacts for graded leads (VA/VB), filled by the pipeline's `apollo` stage.
-- Additive only: two new tables, two functions, two api_caps rows. Nothing existing is changed.
-- Preview (sdqviulivyswrasldkgs) first. Production only with the owner's explicit go-ahead.
--
-- Data note: these rows are Apollo data plus personal data (names, work emails, phones of employees).
-- Apollo's terms limit sharing its data with third parties; keep these tables out of any buyer export
-- until that is cleared in writing with Apollo. RLS is on with no policies: only the service role reads them.

begin;

create table if not exists public.apollo_companies (
  lead_id       bigint primary key references public.msme_leads(lead_id) on delete cascade,
  match         text not null check (match in ('found', 'possible', 'not found', 'check failed')),
  similarity    numeric,
  apollo_org_id text,
  name          text,
  website       text,
  domain        text,
  linkedin_url  text,
  phone         text,
  city          text,
  state         text,
  employees     integer,
  industry      text,
  founded_year  integer,
  candidates    jsonb,
  checked_on    date not null default current_date,
  refresh_by    date not null
);
create index if not exists apollo_companies_refresh on public.apollo_companies(refresh_by);

create table if not exists public.apollo_contacts (
  id               bigserial primary key,
  lead_id          bigint not null references public.msme_leads(lead_id) on delete cascade,
  apollo_person_id text not null,
  name             text,
  first_name       text,
  last_name        text,
  title            text,
  seniority        text,
  email            text,
  email_status     text,
  phone            text,
  linkedin_url     text,
  city             text,
  source           text not null default 'Apollo.io',
  checked_on       date not null default current_date,
  unique (lead_id, apollo_person_id)
);
create index if not exists apollo_contacts_lead on public.apollo_contacts(lead_id);

alter table public.apollo_companies enable row level security;
alter table public.apollo_contacts enable row level security;
revoke all on public.apollo_companies, public.apollo_contacts from public, anon, authenticated;
revoke all on sequence public.apollo_contacts_id_seq from public, anon, authenticated;

-- Monthly credit guards (sc_charge). Start small; raise with:
--   update public.api_caps set free_cap = 1000 where sku = 'apollo_company_search';
insert into public.api_caps values ('apollo_company_search', 200), ('apollo_people_match', 300) on conflict do nothing;

-- Leads the apollo stage still has to check: graded VA/VB, found on Google, not closed, never checked or due again.
create or replace function public.sc_apollo_todo(p_pin text, p_limit int)
returns table(lead_id bigint, enterprise_name text)
language sql stable set search_path = '' as $$
  select l.lead_id, l.enterprise_name
  from public.msme_leads l
  join public.google_place_checks g on g.lead_id = l.lead_id
  left join public.apollo_companies a on a.lead_id = l.lead_id
  where l.pincode = p_pin and l.verified_grade in ('VA', 'VB') and l.enterprise_name is not null
    and g.match not like 'not%' and coalesce(g.business_status, '') <> 'CLOSED_PERMANENTLY'
    and (a.lead_id is null or a.refresh_by <= current_date)
  order by l.verified_score desc nulls last, l.lead_id
  limit p_limit
$$;

-- Run only the Apollo stage (then the summary) for a pincode that has already been through the pipeline.
create or replace function public.sc_enqueue_apollo(p_pin text, p_by text) returns bigint
language sql set search_path = '' as $$
  insert into public.pipeline_queue(pincode, requested_by, stage) values (p_pin, p_by, 'apollo')
  on conflict (pincode) where status in ('queued', 'running', 'paused') do update set requested_by = public.pipeline_queue.requested_by
  returning id
$$;

revoke execute on function public.sc_apollo_todo(text, integer) from public, anon, authenticated;
revoke execute on function public.sc_enqueue_apollo(text, text) from public, anon, authenticated;
grant execute on function public.sc_apollo_todo(text, integer) to service_role;
grant execute on function public.sc_enqueue_apollo(text, text) to service_role;

commit;
