-- Rollback for 15_apollo_contacts.sql. Removes ONLY what 15 created. Deletes all stored Apollo rows.
-- Deploy the pipeline worker without the `apollo` stage first, or queued jobs at that stage will fail.
begin;
drop function if exists public.sc_enqueue_apollo(text, text);
drop function if exists public.sc_apollo_todo(text, integer);
drop table if exists public.apollo_contacts;
drop table if exists public.apollo_companies;
delete from public.api_caps where sku in ('apollo_company_search', 'apollo_people_match');
commit;
