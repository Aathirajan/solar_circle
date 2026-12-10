-- Verify 14_rooftop_imagery.sql on preview (sdqviulivyswrasldkgs). Read-only. Run AFTER applying 14 (the new tables must exist).
-- Before applying, run only the "existing:" lines (first 8) and record them: they must be identical afterwards.
select 'existing: roofs' k, count(*)::text v from public.roofs
union all select 'existing: lead_roofs', count(*)::text from public.lead_roofs
union all select 'existing: solar_insights', count(*)::text from public.solar_insights
union all select 'existing: visual_reviews', count(*)::text from public.visual_reviews
union all select 'existing: imagery_records', count(*)::text from public.imagery_records
union all select 'existing: msme_leads verified', count(*)::text from public.msme_leads where verified_grade in ('VA','VB')
union all select 'existing: trial_shares', count(*)::text from public.trial_shares
union all select 'existing: reservation_requests', count(*)::text from public.reservation_requests
-- after applying:
union all select 'new: roof_sources', (select count(*)::text from public.roof_sources)
union all select 'new: sources storing files', (select string_agg(code, ',') from public.roof_sources where may_store_files)
union all select 'new: bucket public?', (select public::text from storage.buckets where id = 'roof-imagery')
union all select 'new: anon can read roof_images?', has_table_privilege('anon', 'public.roof_images', 'SELECT')::text
union all select 'new: authenticated can read roof_images?', has_table_privilege('authenticated', 'public.roof_images', 'SELECT')::text
union all select 'new: storage policies on roof-imagery', (select count(*)::text from pg_policies where schemaname = 'storage' and qual ilike '%roof-imagery%')
union all select 'new: rls off on new tables', (select coalesce(string_agg(relname, ','), 'none') from pg_class
  where relnamespace = 'public'::regnamespace and relname in ('roof_sources','roof_footprints','roof_images','roof_detections','lead_roof_links','roof_ingest_tasks') and not relrowsecurity)
union all select 'new: duplicate images (roof, sha)', (select count(*)::text from (select roof_id, sha256 from public.roof_images group by 1, 2 having count(*) > 1) d)
union all select 'new: solar rows past 30-day cache', (select count(*)::text from public.roof_solar_retention where overdue);
