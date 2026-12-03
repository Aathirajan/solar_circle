import 'server-only';
import { db } from './supabase/admin';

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
export const STAGE_ORDER = ['udyam', 'grade', 'registry', 'estate', 'prelim', 'places', 'roofs', 'solar', 'finalize', 'stats', 'done'];
export const STAGE_LABEL: Record<string, string> = { udyam: 'Fetching Udyam registrations', grade: 'Grading manufacturers', registry: 'Company register check',
  estate: 'Estate match', prelim: 'Pre-grading', places: 'Google Maps checks', roofs: 'Roof matching', solar: 'Google Solar', finalize: 'Final grades',
  stats: 'Updating pincode summary', done: 'Done' };
