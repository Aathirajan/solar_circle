-- DISPOSABLE VARIANT of supabase/sql/04_schedule.sql — NOT a migration, NOT applied.
-- Derivation: copy of 04_schedule.sql with two mechanical changes, nothing else:
-- (a) the two terminal cron.schedule lines (solarcircle-worker,
--     solarcircle-refresh-due) are removed — no live scheduling;
-- (b) the hardcoded production project ref in sc_poke_worker's URL is
--     replaced with the disposable ref urcqdyqoleyvsrozfzxl, so even a
--     manual invocation can never reach production. All other bytes,
--     including the worker path, headers, and timeout, are identical.
-- The original 04_schedule.sql is preserved unmodified; this file exists so a
-- fresh/empty database can load the sc_poke_worker() function without scheduling
-- anything. Rationale: 04 hardcodes a production worker URL and arms two live
-- cron jobs at apply time; scheduling is deferred until the worker URL and
-- cadence are confirmed for the target environment, then scheduled explicitly.
-- Applied as migration "pipeline_schedule": worker poke every minute while jobs wait, nightly queue of due pincodes.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create or replace function public.sc_poke_worker() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.pipeline_queue where status in ('queued','running')) then
    perform net.http_post(url := 'https://urcqdyqoleyvsrozfzxl.supabase.co/functions/v1/pipeline-worker',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', (select value from public.pipeline_settings where key = 'worker_token')),
      body := '{}'::jsonb, timeout_milliseconds := 5000);
  end if;
end $$;
