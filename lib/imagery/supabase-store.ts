import 'server-only';
/**
 * ImageryStore backed by Supabase (service role). Requires migration 14 to be applied; until then every call
 * fails with "relation does not exist" and nothing is written. Never import from a client component.
 */
import { db } from '../supabase/admin';
import type { ContentType, ImageRow, ImageryStore, Task } from './ingest';
import type { FootprintDeps } from './import-footprints';
import type { FootprintRow } from './open-buildings';

/** Postgres unique_violation on the roof_footprints primary key (roof_id): the roof already has a footprint. */
export function isExistingFootprintConflict(e: { code?: string | null; message?: string | null; details?: string | null } | null | undefined): boolean {
  return !!e && e.code === '23505' && /roof_footprints_pkey/.test(`${e.message ?? ''} ${e.details ?? ''}`);
}

/** Footprint reads/writes for importFootprints (service role). Version guard is applied by the caller.
 * Writes are INSERT-only: an existing footprint is never updated or replaced, whatever a later import supplies. */
export function supabaseFootprintDeps(): FootprintDeps {
  const c = db();
  return {
    async roof(roofId) {
      const { data, error } = await c.from('roofs').select('lat, lng, area_m2, plus_code').eq('roof_id', roofId).maybeSingle();
      if (error) throw new Error(`roofs: ${error.message}`);
      return data;
    },
    async existingVersion(roofId) {
      const { data, error } = await c.from('roof_footprints').select('source_version').eq('roof_id', roofId).maybeSingle();
      if (error) throw new Error(`roof_footprints: ${error.message}`);
      return (data?.source_version as string | undefined) ?? null;
    },
    async insertFootprint(row: FootprintRow) {
      const { error } = await c.from('roof_footprints').insert({ ...row, acquired_on: new Date().toISOString().slice(0, 10) });
      if (!error) return 'inserted';
      if (isExistingFootprintConflict(error)) return 'exists';
      throw new Error(`roof_footprints insert: ${error.message}`);
    },
  };
}

const BUCKET = 'roof-imagery';

export function supabaseImageryStore(): ImageryStore {
  const c = db();
  const ids = new Map<string, number>();
  const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`${what}: ${r.error.message}`);
    return r.data;
  };
  return {
    async sourceId(code) {
      if (!ids.has(code)) ids.set(code, (must(await c.from('roof_sources').select('id').eq('code', code).single(), 'roof_sources') as { id: number }).id);
      return ids.get(code)!;
    },
    async findImage(roofId, sha) {
      return must(await c.from('roof_images').select('id').eq('roof_id', roofId).eq('sha256', sha).maybeSingle(), 'roof_images find');
    },
    async objectExists(path) {
      const [dir, name] = path.split('/');
      const list = must(await c.storage.from(BUCKET).list(dir, { search: name, limit: 1 }), 'storage list');
      return (list ?? []).some((o) => o.name === name);
    },
    async upload(path, bytes, contentType: ContentType) {
      const { error } = await c.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false, cacheControl: '31536000' });
      // Content-addressed: an existing object with this path has identical bytes, so "already exists" is success.
      if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`storage upload: ${error.message}`);
    },
    async insertImage(row: ImageRow) {
      return must(await c.from('roof_images').insert(row).select('id').single(), 'roof_images insert') as { id: string };
    },
    async claimTasks(kind, limit, leaseSeconds) {
      return must(await c.rpc('sc_claim_roof_tasks', { p_kind: kind, p_limit: limit, p_lease_seconds: leaseSeconds }), 'claim') as Task[];
    },
    async finishTask(id, patch) {
      must(await c.from('roof_ingest_tasks').update({ ...patch, locked_until: null, updated_at: new Date().toISOString() }).eq('id', id), 'finish task');
    },
    async enqueue(rows) {
      const r = must(await c.from('roof_ingest_tasks').upsert(rows, { onConflict: 'roof_id,source_id,kind', ignoreDuplicates: true }).select('id'), 'enqueue');
      return (r ?? []).length;
    },
    async charge(sku, n) {
      return must(await c.rpc('sc_charge', { p_sku: sku, p_n: n }), 'sc_charge') === true;
    },
    async signedUrl(path, seconds) {
      return (must(await c.storage.from(BUCKET).createSignedUrl(path, seconds), 'sign') as { signedUrl: string }).signedUrl;
    },
  };
}
