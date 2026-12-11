-- Verify 15_apollo_contacts.sql. Read-only. Every row should say ok = true.
select 'tables exist' as check, count(*) = 2 as ok from pg_tables where schemaname = 'public' and tablename in ('apollo_companies', 'apollo_contacts')
union all
select 'rls on', bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename in ('apollo_companies', 'apollo_contacts')
union all
select 'no anon/authenticated grants', count(*) = 0 from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('apollo_companies', 'apollo_contacts') and grantee in ('anon', 'authenticated')
union all
select 'functions not callable by anon', not has_function_privilege('anon', 'public.sc_apollo_todo(text,integer)', 'execute')
  and not has_function_privilege('anon', 'public.sc_enqueue_apollo(text,text)', 'execute')
union all
select 'credit caps present', count(*) = 2 from public.api_caps where sku in ('apollo_company_search', 'apollo_people_match');
