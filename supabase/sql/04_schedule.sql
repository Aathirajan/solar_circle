-- Applied as migration "pipeline_schedule": worker poke every minute while jobs wait, nightly queue of due pincodes.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create or replace function public.sc_poke_worker() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.pipeline_queue where status in ('queued','running')) then
    perform net.http_post(url := 'https://ocxlnsubntsrmexxpqwr.supabase.co/functions/v1/pipeline-worker',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', (select value from public.pipeline_settings where key = 'worker_token')),
      body := '{}'::jsonb, timeout_milliseconds := 5000);
  end if;
end $$;
select cron.schedule('solarcircle-worker', '* * * * *', 'select public.sc_poke_worker()');
select cron.schedule('solarcircle-refresh-due', '40 20 * * *', 'select public.sc_enqueue_due(5)');
