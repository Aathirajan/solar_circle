import 'server-only';
import { db } from './supabase/admin';

/** Privileged worker trigger. Server only: reads the worker token via the
 * service-role client. UI stage labels live in ./pipeline-stages (import-free)
 * so client components can never drag this module into a browser bundle. */

/** Wake the pipeline worker now instead of waiting for the next minute. */
export async function pokeWorker() {
  const { data } = await db().from('pipeline_settings').select('value').eq('key', 'worker_token').single();
  if (!data?.value) return;
  try {
    await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/pipeline-worker`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-worker-token': data.value }, body: '{}', signal: AbortSignal.timeout(2500),
    });
  } catch { /* the worker keeps running after we stop waiting; cron also picks the job up within a minute */ }
}

