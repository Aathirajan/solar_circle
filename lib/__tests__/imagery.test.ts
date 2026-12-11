import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  backoff, enqueue, imageSize, ingestImage, publicImageUrl, runTasks, safeError, sha256Hex, sniffContentType, storagePathFor,
  type ImageRow, type ImageryStore, type Task,
} from '../imagery/ingest';
import { SOURCES, canStoreFiles, retainUntil } from '../imagery/sources';
import { headerIndex, matchFootprints, notOlder, parseObRow, plusCodeIndex, splitCsvLine, toMultiPolygonEwkt } from '../imagery/open-buildings';

// ---------- fixtures ----------
const png = (w: number, h: number, salt = 0) => {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
  b[39] = salt;
  return b;
};
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);

function fakeStore(over: Partial<{ cap: number; tasks: Task[] }> = {}) {
  const images: (ImageRow & { id: string })[] = [];
  const objects = new Map<string, Uint8Array>();
  const tasks = new Map<number, Task & { status: string; next_attempt_at?: string; last_error?: string | null; result_ref?: string | null; cost_units?: number }>();
  for (const t of over.tasks ?? []) tasks.set(t.id, { ...t, status: 'queued' });
  const ids = new Map(Object.keys(SOURCES).map((c, i) => [c, i + 1]));
  let charged = 0;
  const store: ImageryStore & { images: typeof images; objects: typeof objects; tasks: typeof tasks; uploads: number; clock: () => number } = {
    images, objects, tasks, uploads: 0, clock: () => Date.now(),
    sourceId: async (c) => { const v = ids.get(c); if (!v) throw new Error('no source'); return v; },
    findImage: async (roof, sha) => images.find((i) => i.roof_id === roof && i.sha256 === sha) ?? null,
    objectExists: async (p) => objects.has(p),
    upload: async (p, b) => { store.uploads++; objects.set(p, b); },
    insertImage: async (row) => {
      if (images.some((i) => i.roof_id === row.roof_id && i.sha256 === row.sha256)) throw new Error('duplicate key');
      const id = `img-${images.length + 1}`; images.push({ ...row, id }); return { id };
    },
    claimTasks: async (_k, limit) => {
      // mirrors sc_claim_roof_tasks: only tasks whose retry time has come
      const ready = [...tasks.values()].filter((t) => (t.status === 'queued' || t.status === 'failed') && t.attempts < t.max_attempts
        && (!t.next_attempt_at || Date.parse(t.next_attempt_at) <= store.clock())).slice(0, limit);
      for (const t of ready) { t.status = 'running'; t.attempts++; }
      return ready.map((t) => ({ ...t }));
    },
    finishTask: async (id, patch) => { Object.assign(tasks.get(id)!, patch); if (patch.status === 'queued') tasks.get(id)!.attempts--; },
    enqueue: async (rows) => {
      let n = 0;
      for (const r of rows) {
        if ([...tasks.values()].some((t) => t.roof_id === r.roof_id && t.source_id === r.source_id && t.kind === r.kind)) continue;
        const id = tasks.size + 1; tasks.set(id, { id, ...r, attempts: 0, max_attempts: 5, status: 'queued' }); n++;
      }
      return n;
    },
    charge: async (_s, n) => { if (charged + n > (over.cap ?? Infinity)) return false; charged += n; return true; },
    signedUrl: async (p, s) => `https://signed.example/${p}?exp=${s}`,
  };
  return store;
}
const task = (id: number, roof_id = id): Task => ({ id, roof_id, source_id: 1, kind: 'image', attempts: 0, max_attempts: 3 });

// ---------- licensing ----------
describe('sources and retention', () => {
  it('only SolarCircle-owned site photos may be stored as files; every Google/Bing image source is reference-only', () => {
    expect(Object.values(SOURCES).filter((s) => s.mayStoreFiles).map((s) => s.code)).toEqual(['solarcircle_site_photo']);
    for (const c of ['google_maps_embed', 'google_maps_static', 'bing_aerial_link']) {
      expect(SOURCES[c].retention).toBe('reference_only');
      expect(canStoreFiles(c)).toBe(false);
    }
  });
  it('Google Solar data is a 30-day cache; permanent sources have no expiry; reference-only cannot be retained', () => {
    expect(retainUntil('google_solar_api', '2026-11-28')).toBe('2026-12-28');
    expect(retainUntil('open_buildings_v3', '2026-12-08')).toBeNull();
    expect(() => retainUntil('google_maps_static', '2026-12-08')).toThrow(/reference-only/);
    expect(() => retainUntil('nope', '2026-12-08')).toThrow(/unknown/);
  });
  it('the code registry matches the migration seed exactly', () => {
    const sql = readFileSync(join(__dirname, '../../supabase/sql/14_rooftop_imagery.sql'), 'utf8');
    for (const s of Object.values(SOURCES)) {
      const row = sql.match(new RegExp(`\\('${s.code}',[\\s\\S]*?'(permanent|cache_30d|reference_only)', (true|false), (true|false), '2026-12-08'`));
      expect(row, s.code).not.toBeNull();
      expect([row![1], row![2] === 'true', row![3] === 'true']).toEqual([s.retention, s.mayStoreFiles, s.publicDisplay]);
    }
  });
});

// ---------- file handling ----------
describe('image bytes', () => {
  it('detects type from the bytes and reads dimensions; unknown formats are rejected', () => {
    expect(sniffContentType(png(640, 480))).toBe('image/png');
    expect(imageSize(png(640, 480), 'image/png')).toEqual({ width: 640, height: 480 });
    expect(sniffContentType(jpeg(1024, 768))).toBe('image/jpeg');
    expect(imageSize(jpeg(1024, 768), 'image/jpeg')).toEqual({ width: 1024, height: 768 });
    expect(sniffContentType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });
  it('content-addressed storage path: no roof id, lead id or name in it', () => {
    const sha = sha256Hex(png(1, 1));
    expect(storagePathFor(sha, 'image/png')).toBe(`${sha.slice(0, 2)}/${sha}.png`);
    expect(() => storagePathFor('../../etc', 'image/png')).toThrow();
  });
});

describe('ingestImage', () => {
  const base = { roofId: 66900, sourceCode: 'solarcircle_site_photo', capturedOn: '2026-12-01', licenceNote: 'owner consent #12', acquiredOn: '2026-12-08' };
  it('stores a permitted image with its metadata and attribution source', async () => {
    const s = fakeStore();
    const r = await ingestImage(s, { ...base, bytes: png(800, 600), center: { lat: 12.75, lng: 77.82 }, gsdM: 0.05, quality: 'high' });
    expect(r.status).toBe('stored');
    expect(s.images[0]).toMatchObject({ roof_id: 66900, source_id: 6, content_type: 'image/png', width_px: 800, height_px: 600, gsd_m: 0.05,
      captured_on: '2026-12-01', capture_precision: 'day', acquired_on: '2026-12-08', retain_until: null, public_ok: false,
      center: 'SRID=4326;POINT(77.82 12.75)', licence_note: 'owner consent #12' });
    expect(s.objects.has(r.path)).toBe(true);
  });
  it('the same picture twice for a roof is a duplicate: no second row, no second upload', async () => {
    const s = fakeStore();
    const a = await ingestImage(s, { ...base, bytes: png(10, 10) });
    const b = await ingestImage(s, { ...base, bytes: png(10, 10) });
    expect([a.status, b.status, b.id]).toEqual(['stored', 'duplicate', a.id]);
    expect([s.images.length, s.uploads]).toEqual([1, 1]);
  });
  it('the same file on two roofs (shared building) is uploaded once and recorded per roof', async () => {
    const s = fakeStore();
    await ingestImage(s, { ...base, roofId: 1, bytes: png(10, 10) });
    await ingestImage(s, { ...base, roofId: 2, bytes: png(10, 10) });
    expect([s.images.map((i) => i.roof_id), s.uploads]).toEqual([[1, 2], 1]);
  });
  it('a retry after a failed DB insert re-uses the already uploaded object', async () => {
    const s = fakeStore();
    const insert = s.insertImage;
    s.insertImage = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockImplementation(insert);
    await expect(ingestImage(s, { ...base, bytes: png(5, 5) })).rejects.toThrow('timeout');
    expect((await ingestImage(s, { ...base, bytes: png(5, 5) })).status).toBe('stored');
    expect(s.uploads).toBe(1);
  });
  it('refuses Google, Bing and unknown sources before touching storage', async () => {
    for (const c of ['google_maps_static', 'google_maps_embed', 'google_solar_api', 'bing_aerial_link', 'open_buildings_v3']) {
      const s = fakeStore();
      await expect(ingestImage(s, { ...base, sourceCode: c, bytes: png(5, 5) })).rejects.toThrow(/does not allow storing/);
      expect(s.uploads + s.images.length).toBe(0);
    }
    await expect(ingestImage(fakeStore(), { ...base, sourceCode: 'esri', bytes: png(5, 5) })).rejects.toThrow(/unknown/);
  });
  it('rejects bad input instead of guessing', async () => {
    const s = fakeStore();
    await expect(ingestImage(s, { ...base, bytes: new TextEncoder().encode('hello') })).rejects.toThrow(/not a JPEG/);
    await expect(ingestImage(s, { ...base, bytes: new Uint8Array(0) })).rejects.toThrow(/empty/);
    await expect(ingestImage(s, { ...base, bytes: png(1, 1), roofId: -1 })).rejects.toThrow(/roof id/);
    await expect(ingestImage(s, { ...base, bytes: png(1, 1), capturedOn: 'last year' })).rejects.toThrow(/YYYY-MM-DD/);
    await expect(ingestImage(s, { ...base, bytes: png(1, 1), center: { lat: 120, lng: 0 } })).rejects.toThrow(/centre/);
    await expect(ingestImage(s, { ...base, bytes: png(1, 1), publicOk: true, licenceNote: null })).rejects.toThrow(/consent/);
  });
  it('unknown capture date is recorded as unknown, not as today', async () => {
    const s = fakeStore();
    await ingestImage(s, { ...base, capturedOn: null, bytes: png(2, 2) });
    expect(s.images[0]).toMatchObject({ captured_on: null, capture_precision: 'unknown' });
  });
  it('a signed URL is produced only for images cleared for public display', async () => {
    const s = fakeStore();
    expect(await publicImageUrl(s, { storage_path: 'ab/x.png', public_ok: false, status: 'stored' })).toBeNull();
    expect(await publicImageUrl(s, { storage_path: 'ab/x.png', public_ok: true, status: 'expired' })).toBeNull();
    expect(await publicImageUrl(s, { storage_path: 'ab/x.png', public_ok: true, status: 'stored' })).toBe('https://signed.example/ab/x.png?exp=600');
  });
});

// ---------- queue ----------
describe('runTasks: batches, retries, resume, cost caps', () => {
  it('processes every ready task in batches; one failure does not stop the rest', async () => {
    const s = fakeStore({ tasks: [1, 2, 3, 4, 5].map((i) => task(i)) });
    const r = await runTasks(s, 'image', async (t) => { if (t.id === 3) throw new Error('boom'); return { status: 'done', resultRef: `r${t.id}` }; }, { batch: 2 });
    expect(r).toMatchObject({ claimed: 5, done: 4, failed: 1, stoppedBy: 'empty' });
    expect(s.tasks.get(3)).toMatchObject({ status: 'failed', last_error: 'boom' });
    expect(s.tasks.get(1)).toMatchObject({ status: 'done', result_ref: 'r1' });
  });
  it('failed tasks are retried with backoff until max_attempts, then left failed', async () => {
    const s = fakeStore({ tasks: [task(1)] });
    let calls = 0;
    for (let i = 0; i < 5; i++) {
      await runTasks(s, 'image', async () => { calls++; throw new Error('x'); });
      expect(await runTasks(s, 'image', async () => { calls++; return { status: 'done' }; })).toMatchObject({ claimed: 0 }); // not before its retry time
      const later = Date.now() + (i + 1) * 2 * 86400000; s.clock = () => later;
    }
    expect(calls).toBe(3); // max_attempts
    expect(s.tasks.get(1)).toMatchObject({ status: 'failed', attempts: 3 });
    const t0 = Date.parse('2026-12-08T00:00:00Z');
    expect([1, 2, 3, 20].map((a) => (Date.parse(backoff(a, t0)) - t0) / 60000)).toEqual([5, 10, 20, 1440]);
  });
  it('resumes after interruption: unfinished tasks are picked up by the next run, finished ones are not redone', async () => {
    const s = fakeStore({ tasks: [1, 2, 3, 4].map((i) => task(i)) });
    const seen: number[] = [];
    await runTasks(s, 'image', async (t) => { seen.push(t.id); return { status: 'done' }; }, { maxTasks: 2, batch: 2 });
    await runTasks(s, 'image', async (t) => { seen.push(t.id); return { status: 'done' }; });
    expect(seen).toEqual([1, 2, 3, 4]);
  });
  it('stops at the free-tier cap and puts claimed tasks back without spending an attempt', async () => {
    const s = fakeStore({ cap: 2, tasks: [1, 2, 3, 4].map((i) => task(i)) });
    const handler = vi.fn(async () => ({ status: 'done' as const }));
    const r = await runTasks(s, 'solar', handler, { batch: 2, sku: 'solar_building_insights' });
    expect(r).toMatchObject({ done: 2, deferred: 2, stoppedBy: 'cap' });
    expect(handler).toHaveBeenCalledTimes(2);
    expect([s.tasks.get(3)!.status, s.tasks.get(3)!.attempts]).toEqual(['queued', 0]);
  });
  it('respects the time budget', async () => {
    let t = 0;
    const s = fakeStore({ tasks: [1, 2, 3].map((i) => task(i)) });
    const r = await runTasks(s, 'image', async () => { t += 60; return { status: 'done' }; }, { batch: 1, budgetMs: 100, now: () => t });
    expect(r).toMatchObject({ done: 2, stoppedBy: 'budget' });
  });
  it('errors are stored without keys, tokens or secrets', () => {
    expect(safeError(new Error('GET https://solar.googleapis.com/v1/x?location=1&key=AIzaSyDUMMYDUMMYDUMMY123 failed'))).toBe(
      'GET https://solar.googleapis.com/v1/x?location=1&key=[redacted] failed');
    expect(safeError('bad sb_secret_abcDEF123 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig_part')).toBe('bad [redacted] and [redacted]');
    expect(safeError('x'.repeat(900))).toHaveLength(500);
  });
  it('enqueue is idempotent and ignores bad ids', async () => {
    const s = fakeStore();
    expect(await enqueue(s, [1, 2, 2, -4, 1.5, 3, 0], 'open_buildings_v3', 'footprint')).toBe(4); // roof 0 is real
    expect(await enqueue(s, [1, 2, 3, 4], 'open_buildings_v3', 'footprint')).toBe(1);
    expect(s.tasks.size).toBe(5);
  });
});

// ---------- Open Buildings ----------
describe('Open Buildings footprints', () => {
  const header = 'latitude,longitude,area_in_meters,confidence,geometry,full_plus_code';
  const poly = 'POLYGON((77.8190 12.7510, 77.8195 12.7510, 77.8195 12.7514, 77.8190 12.7514, 77.8190 12.7510))';
  const line = (code: string, conf = '0.97', wkt = poly) => `12.7512,77.8192,4783.2,${conf},"${wkt}",${code}`;
  const idx = headerIndex(header);
  const row = (l: string) => parseObRow(splitCsvLine(l), idx);

  it('parses a row and converts the polygon to a MultiPolygon in WGS84', () => {
    expect(row(line('7J4VQRQ9+F2'))).toMatchObject({ lat: 12.7512, lng: 77.8192, areaM2: 4783.2, confidence: 0.97, plusCode: '7J4VQRQ9+F2' });
    expect(toMultiPolygonEwkt(poly)).toBe('SRID=4326;MULTIPOLYGON(((77.8190 12.7510, 77.8195 12.7510, 77.8195 12.7514, 77.8190 12.7514, 77.8190 12.7510)))');
  });
  it('drops malformed rows instead of inventing values', () => {
    expect(row(line('7J4VQRQ9+F2', '1.4'))).toBeNull();
    expect(row(line('NOT-A-CODE'))).toBeNull();
    expect(row(line('7J4VQRQ9+F2', '0.9', 'POLYGON((1 1, 2 2, 1 1))'))).toBeNull();                 // too few points
    expect(row(line('7J4VQRQ9+F2', '0.9', 'POLYGON((1 1, 2 2, 3 3, 4 4))'))).toBeNull();            // not closed
    expect(row(line('7J4VQRQ9+F2', '0.9', 'POLYGON((1 1, 2 2, 3 3, 1 1)); DROP TABLE roofs'))).toBeNull();
    expect(() => headerIndex('latitude,longitude')).toThrow(/missing column/);
  });
  it('matches to existing roofs by plus code only; ambiguous codes and unknown buildings are skipped', () => {
    const { index, ambiguous } = plusCodeIndex([{ roof_id: 66900, plus_code: '7J4VQRQ9+F2' }, { roof_id: 1, plus_code: '7J4VQRQ9+GG' }, { roof_id: 2, plus_code: '7J4VQRQ9+GG' }]);
    expect(ambiguous).toBe(1);
    const rows = [line('7J4VQRQ9+F2'), line('7J4VQRQ9+GG'), line('7J4VQRQ9+HH'), line('7J4VQRQ9+F2')].map(row).filter((r) => r !== null);
    const m = matchFootprints(rows, index, new Map(), 1, 'v3');
    expect(m.upserts.map((u) => u.roof_id)).toEqual([66900]);
    expect([m.unmatched, m.duplicates]).toEqual([2, 1]);
    expect(m.upserts[0]).toMatchObject({ area_m2: 4783.2, confidence: 0.97, source_version: 'v3', footprint: expect.stringMatching(/^SRID=4326;MULTIPOLYGON/) });
  });
  it('never replaces a footprint from a newer dataset version with an older one', () => {
    expect([notOlder('v3', 'v3'), notOlder('v3.1', 'v3'), notOlder('v2', 'v3'), notOlder('v3', null)]).toEqual([true, true, false, true]);
    const r = row(line('7J4VQRQ9+F2'))!;
    const m = matchFootprints([r], new Map([['7J4VQRQ9+F2', 66900]]), new Map([[66900, 'v4']]), 1, 'v3');
    expect([m.upserts.length, m.skippedOlder]).toEqual([0, 1]);
  });
});

// ---------- migration and public exposure ----------
describe('migration 14 safety', () => {
  const sql = readFileSync(join(__dirname, '../../supabase/sql/14_rooftop_imagery.sql'), 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  it('is additive: no drops, deletes, truncates or changes to existing tables', () => {
    expect(code).not.toMatch(/\b(drop\s+table|truncate|delete\s+from)\b/i);
    for (const t of ['roofs', 'lead_roofs', 'solar_insights', 'visual_reviews', 'imagery_records', 'msme_leads', 'api_usage', 'api_caps', 'trial_shares']) {
      expect(code).not.toMatch(new RegExp(`alter\\s+table\\s+(public\\.)?${t}\\b`, 'i'));
      expect(code).not.toMatch(new RegExp(`(update|insert\\s+into)\\s+(public\\.)?${t}\\b`, 'i'));
    }
  });
  it('locks every new table and view away from anon/authenticated; bucket is private with no object policies', () => {
    for (const t of ['roof_sources', 'roof_footprints', 'roof_images', 'roof_detections', 'lead_roof_links', 'roof_ingest_tasks']) expect(code).toContain(`'${t}'`);
    expect(code).toMatch(/enable row level security/);
    expect(code).not.toMatch(/create\s+policy/i);
    expect(code).not.toMatch(/grant\s+(select|insert|update|delete|all)/i);
    expect(code).toMatch(/values \('roof-imagery', 'roof-imagery', false,/);
  });
  it('the rollback removes only what 14 created', () => {
    const rb = readFileSync(join(__dirname, '../../supabase/sql/14_rollback.sql'), 'utf8').replace(/--.*$/gm, '');
    const dropped = [...rb.matchAll(/drop (?:table|view|function) if exists public\.(\w+)/g)].map((m) => m[1]);
    expect(dropped.sort()).toEqual(['lead_roof_all', 'lead_roof_links', 'roof_detections', 'roof_footprints', 'roof_image_current', 'roof_imagery_timeline',
      'roof_images', 'roof_ingest_tasks', 'roof_solar_retention', 'roof_sources', 'sc_claim_roof_tasks', 'sc_roof_image_source_check'].sort());
  });
});

describe('public trial pages stay free of imagery internals', () => {
  it('trial data layer and page never read the imagery tables, storage or paths', () => {
    for (const f of ['lib/trial-public.ts', 'lib/trial.ts', 'app/t/[token]/page.tsx']) {
      const src = readFileSync(join(__dirname, '../..', f), 'utf8');
      expect(src, f).not.toMatch(/roof_images|roof_ingest_tasks|roof_sources|roof-imagery|storage_path|sha256|\.storage\b/);
    }
  });
  it('imagery code is server-only (never imported by a client component)', () => {
    const src = readFileSync(join(__dirname, '../imagery/ingest.ts'), 'utf8');
    expect(src).toContain("from 'node:crypto'");
    expect(src).not.toMatch(/^['"]use client['"]/m);
  });
});

// ---------- footprint import (task-driven) ----------
import { importFootprints, type FootprintDeps } from '../imagery/import-footprints';
import { checkAgainstRoof, type ObRow, type FootprintRow } from '../imagery/open-buildings';

describe('importFootprints', () => {
  const sq = 'POLYGON((77.8190 12.7510, 77.8195 12.7510, 77.8195 12.7514, 77.8190 12.7514, 77.8190 12.7510))';
  const ob = (code: string, o: Partial<ObRow> = {}): ObRow => ({ lat: 12.7512, lng: 77.8192, areaM2: 4783.2, confidence: 0.97, wkt: sq, plusCode: code, ...o });
  const roofs: Record<number, { lat: number; lng: number; area_m2: number | null; plus_code: string | null }> = {
    1: { lat: 12.7512, lng: 77.8192, area_m2: 4783, plus_code: '7J4VQRQ9+F2XX' },   // ok
    2: { lat: 12.7512, lng: 77.8192, area_m2: 4783, plus_code: '7J4VQRQ9+G3XX' },   // not in tile
    3: { lat: 12.7512, lng: 77.8192, area_m2: 4783, plus_code: '7J4VQRQ9+H4XX' },   // two tile rows
    4: { lat: 12.7512, lng: 77.8192, area_m2: 2000, plus_code: '7J4VQRQ9+J5XX' },   // area disagrees
    5: { lat: 12.7600, lng: 77.8192, area_m2: 4783, plus_code: '7J4VQRQ9+M6XX' },   // ~1 km away
    6: { lat: 12.7512, lng: 77.8192, area_m2: 4783, plus_code: '7J4VQRQ9+P7XX' },   // newer version stored
  };
  const tile = new Map<string, ObRow[]>([
    ['7J4VQRQ9+F2XX', [ob('7J4VQRQ9+F2XX')]], ['7J4VQRQ9+H4XX', [ob('7J4VQRQ9+H4XX'), ob('7J4VQRQ9+H4XX', { areaM2: 10 })]],
    ['7J4VQRQ9+J5XX', [ob('7J4VQRQ9+J5XX')]], ['7J4VQRQ9+M6XX', [ob('7J4VQRQ9+M6XX')]], ['7J4VQRQ9+P7XX', [ob('7J4VQRQ9+P7XX')]],
  ]);
  const setup = () => {
    const s = fakeStore();
    const written = new Map<number, FootprintRow>([[6, { source_version: 'v4' } as FootprintRow]]);
    const deps: FootprintDeps = {
      roof: async (id) => roofs[id] ?? null,
      existingVersion: async (id) => written.get(id)?.source_version ?? null,
      insertFootprint: async (r) => { if (written.has(r.roof_id)) return 'exists'; written.set(r.roof_id, r); return 'inserted'; },
    };
    return { s, deps, written };
  };
  it('imports only confirmed matches and records why every other roof was skipped', async () => {
    const { s, deps, written } = setup();
    await enqueue(s, [1, 2, 3, 4, 5, 6], 'open_buildings_v3', 'footprint');
    const r = await importFootprints(s, deps, tile);
    expect(r.reasons).toEqual({ imported: 1, not_found: 1, ambiguous: 1, area_mismatch: 1, centre_mismatch: 1, newer_exists: 1 });
    expect(written.get(1)).toMatchObject({ source_version: 'v3', confidence: 0.97, area_m2: 4783.2, plus_code: '7J4VQRQ9+F2XX', source_id: 1 });
    expect(written.get(6)!.source_version).toBe('v4');
    expect([...s.tasks.values()].map((t) => [t.roof_id, t.status, t.result_ref])).toEqual([
      [1, 'done', 'footprint'], [2, 'skipped', 'not_found'], [3, 'skipped', 'ambiguous'], [4, 'skipped', 'area_mismatch'],
      [5, 'skipped', 'centre_mismatch'], [6, 'skipped', 'newer_exists']]);
  });
  it('is idempotent and resumable: a second run finds nothing to do; an interrupted run continues where it stopped', async () => {
    const { s, deps } = setup();
    await enqueue(s, [1, 2, 3, 4, 5, 6], 'open_buildings_v3', 'footprint');
    const first = await importFootprints(s, deps, tile, { maxTasks: 2, batch: 2 });
    const rest = await importFootprints(s, deps, tile);
    const again = await importFootprints(s, deps, tile);
    expect([first.claimed, rest.claimed, again.claimed]).toEqual([2, 4, 0]);
    expect(await enqueue(s, [1, 2, 3], 'open_buildings_v3', 'footprint')).toBe(0);
  });
  it('a write failure is retried later, not lost', async () => {
    const { s, deps } = setup();
    deps.insertFootprint = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue('inserted');
    await enqueue(s, [1], 'open_buildings_v3', 'footprint');
    expect((await importFootprints(s, deps, tile)).failed).toBe(1);
    s.clock = () => Date.now() + 3_600_000;
    expect((await importFootprints(s, deps, tile)).reasons).toEqual({ imported: 1 });
  });
  it('an existing footprint is never overwritten: the task is skipped as exists and the stored row is unchanged', async () => {
    const { s, deps, written } = setup();
    const stored = { roof_id: 1, footprint: 'SRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 1,0 0)))', source_version: 'v3' } as FootprintRow;
    written.set(1, stored);
    await enqueue(s, [1], 'open_buildings_v3', 'footprint');
    const r = await importFootprints(s, deps, tile);
    expect(r.reasons).toEqual({ exists: 1 });
    expect(written.get(1)).toBe(stored);
    expect(s.tasks.get(1)).toMatchObject({ status: 'skipped', result_ref: 'exists' });
  });
  it('a writer error fails the task (retried later), never counted as imported', async () => {
    const { s, deps } = setup();
    deps.insertFootprint = vi.fn().mockRejectedValue(new Error('roof_footprints insert: new row violates check constraint'));
    await enqueue(s, [1], 'open_buildings_v3', 'footprint');
    const r = await importFootprints(s, deps, tile);
    expect(r).toMatchObject({ failed: 1, done: 0, reasons: {} });
    expect(s.tasks.get(1)).toMatchObject({ status: 'failed' });
  });
  it('cross-check thresholds', () => {
    const base = { lat: 12.7512, lng: 77.8192, area_m2: 4783 };
    expect(checkAgainstRoof(ob('x', { areaM2: 4870 }), base)).toEqual({ ok: true });                 // +1.8%
    expect(checkAgainstRoof(ob('x', { areaM2: 4900 }), base)).toEqual({ ok: false, reason: 'area_mismatch' });
    expect(checkAgainstRoof(ob('x', { lat: 12.75124 }), base)).toEqual({ ok: true });                // ~4.4 m
    expect(checkAgainstRoof(ob('x', { lat: 12.75126 }), base)).toEqual({ ok: false, reason: 'centre_mismatch' });
    expect(checkAgainstRoof(ob('x'), { ...base, area_m2: null })).toEqual({ ok: false, reason: 'no_roof_area' });
  });
});
