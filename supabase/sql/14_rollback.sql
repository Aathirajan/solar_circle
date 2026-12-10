-- Rollback for 14_rooftop_imagery.sql. Removes ONLY what 14 created; existing tables and rows are untouched.
-- Run the storage step first: a bucket with objects cannot be dropped. Export roof_images/roof_footprints first if they hold data worth keeping.
-- Preview (sdqviulivyswrasldkgs) only.

-- Step 1 (only if the bucket has files): remove files through the Storage API (service role), e.g.
--   supabase storage rm -r ss:///roof-imagery --experimental      (or the dashboard). Direct DELETE on storage.objects is not supported.

begin;
drop view if exists public.roof_solar_retention;
drop view if exists public.roof_imagery_timeline;
drop view if exists public.roof_image_current;
drop view if exists public.lead_roof_all;
drop function if exists public.sc_claim_roof_tasks(text, integer, integer);
drop table if exists public.roof_ingest_tasks;
drop table if exists public.lead_roof_links;
drop table if exists public.roof_detections;
drop trigger if exists roof_images_source_check on public.roof_images;
drop table if exists public.roof_images;
drop function if exists public.sc_roof_image_source_check();
drop table if exists public.roof_footprints;
drop table if exists public.roof_sources;
delete from storage.buckets where id = 'roof-imagery' and not exists (select 1 from storage.objects where bucket_id = 'roof-imagery');
commit;
