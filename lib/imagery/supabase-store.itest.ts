/**
 * Integration test of the Supabase-backed imagery store against PREVIEW (sdqviulivyswrasldkgs) only.
 * Not part of the default suite (vitest includes lib/__tests__ only). Run with a config that aliases
 * 'server-only' to an empty module and loads .env.local. It creates one random test PNG and a few test tasks,
 * and removes exactly those at the end (matched by their own sha256 / ids). It never touches existing rows.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { db } from '../supabase/admin';
import { ingestImage, publicImageUrl, runTasks, sha256Hex } from './ingest';
import { supabaseImageryStore } from './supabase-store';

const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://x').hostname.split('.')[0];
if (ref !== 'sdqviulivyswrasldkgs') throw new Error('integration tests run on preview only');

const png = () => {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, 32); new DataView(b.buffer).setUint32(20, 24);
  b.set(randomBytes(32), 32);
  return b;
};

describe('supabase imagery store (preview)', () => {
  const store = supabaseImageryStore();
  const c = db();
  let roofId = 0;
  const bytes = png();
  const sha = sha256Hex(bytes);
  let path = '';
  const taskIds: number[] = [];

  beforeAll(async () => {
    // A real roof that is not on the live trial share; read-only lookup.
    const { data, error } = await c.from('roofs').select('roof_id').not('roof_id', 'in', '(65841,66900,67191)').order('roof_id').limit(1).single();
    if (error) throw new Error(error.message);
    roofId = data.roof_id;
  });

  afterAll(async () => {
    await c.from('roof_images').delete().eq('sha256', sha);
    if (path) await c.storage.from('roof-imagery').remove([path]);
    if (taskIds.length) await c.from('roof_ingest_tasks').delete().in('id', taskIds);
  });

  it('resolves source ids from roof_sources', async () => {
    expect(await store.sourceId('solarcircle_site_photo')).toBeGreaterThan(0);
    await expect(store.sourceId('no_such_source')).rejects.toThrow();
  });

  it('stores a permitted image, then treats the same bytes as a duplicate', async () => {
    const a = await ingestImage(store, { roofId, sourceCode: 'solarcircle_site_photo', bytes, capturedOn: '2026-12-08', licenceNote: 'integration test' });
    path = a.path;
    expect(a.status).toBe('stored');
    expect(await store.objectExists(a.path)).toBe(true);
    const b = await ingestImage(store, { roofId, sourceCode: 'solarcircle_site_photo', bytes });
    expect([b.status, b.id]).toEqual(['duplicate', a.id]);
    const { data } = await c.from('roof_images').select('width_px, height_px, bytes, content_type, retain_until, public_ok').eq('sha256', sha);
    expect(data).toEqual([{ width_px: 32, height_px: 24, bytes: 64, content_type: 'image/png', retain_until: null, public_ok: false }]);
  });

  it('the database itself refuses image rows from sources that may not store files', async () => {
    const google = await store.sourceId('google_maps_static');
    const { error } = await c.from('roof_images').insert({ roof_id: roofId, source_id: google, storage_path: `${sha.slice(0, 2)}/${'0'.repeat(64)}.png`,
      content_type: 'image/png', bytes: 1, sha256: '0'.repeat(64) });
    expect(error?.message).toMatch(/may not store image files/);
  });

  it('signed URLs work for the service role and return the exact bytes; consent gate holds', async () => {
    expect(await publicImageUrl(store, { storage_path: path, public_ok: false, status: 'stored' })).toBeNull();
    const url = await store.signedUrl(path, 60);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(sha256Hex(new Uint8Array(await res.arrayBuffer()))).toBe(sha);
  });

  it('queue: enqueue is idempotent, failures back off, expired leases are reclaimed', async () => {
    const sid = await store.sourceId('solarcircle_site_photo');
    expect(await store.enqueue([{ roof_id: roofId, source_id: sid, kind: 'image' }])).toBe(1);
    expect(await store.enqueue([{ roof_id: roofId, source_id: sid, kind: 'image' }])).toBe(0);
    const { data: t } = await c.from('roof_ingest_tasks').select('id').eq('roof_id', roofId).eq('source_id', sid).eq('kind', 'image').single();
    taskIds.push(t!.id);

    const r1 = await runTasks(store, 'image', async () => { throw new Error('boom key=AIzaFAKEFAKEFAKE'); }, { maxTasks: 1 });
    expect(r1).toMatchObject({ claimed: 1, failed: 1 });
    const { data: f } = await c.from('roof_ingest_tasks').select('status, attempts, last_error, next_attempt_at').eq('id', t!.id).single();
    expect(f).toMatchObject({ status: 'failed', attempts: 1, last_error: 'boom key=[redacted]' });
    expect(Date.parse(f!.next_attempt_at)).toBeGreaterThan(Date.now());
    expect((await runTasks(store, 'image', async () => ({ status: 'done' }), { maxTasks: 1 })).claimed).toBe(0); // not before backoff

    // Simulate an interrupted worker: running with an expired lease, retry time reached.
    await c.from('roof_ingest_tasks').update({ status: 'running', locked_until: new Date(Date.now() - 1000).toISOString(),
      next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq('id', t!.id);
    const r2 = await runTasks(store, 'image', async () => ({ status: 'done', resultRef: 'ok' }), { maxTasks: 1 });
    expect(r2).toMatchObject({ claimed: 1, done: 1 });
    const { data: d } = await c.from('roof_ingest_tasks').select('status, attempts, locked_until').eq('id', t!.id).single();
    expect(d).toMatchObject({ status: 'done', attempts: 2, locked_until: null });
  });
});
