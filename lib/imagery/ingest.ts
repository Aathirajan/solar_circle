/**
 * Rooftop imagery ingestion core. Server-only (service role). Idempotent and resumable:
 *  - files are content-addressed (storage path = sha256), so a retry re-uses the same object;
 *  - (roof_id, sha256) is unique, so the same picture is never recorded twice for a roof;
 *  - every capture is kept; the "current" image is chosen by the roof_image_current view
 *    (newest capture, then quality, then resolution), so an older image never displaces a newer one;
 *  - work is claimed in batches with leases (sc_claim_roof_tasks); an interrupted run's lease expires
 *    and the task is picked up again; failures back off exponentially up to max_attempts;
 *  - metered calls are charged against the existing api_usage/api_caps free-tier caps first (sc_charge):
 *    when the cap is reached the batch stops and the tasks stay queued for next month.
 * Storage paths, roof ids and source refs never leave the server; public pages get at most a short-lived signed URL.
 */
import { createHash } from 'node:crypto';
import { canStoreFiles, retainUntil, sourceRule } from './sources';

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const SIGNED_URL_SECONDS = 600;

export type ContentType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/tiff';
const EXT: Record<ContentType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/tiff': 'tif' };

export type Task = { id: number; roof_id: number; source_id: number; kind: string; attempts: number; max_attempts: number };

/** Everything the pipeline needs from Supabase, so tests can use an in-memory fake. */
export interface ImageryStore {
  sourceId(code: string): Promise<number>;
  findImage(roofId: number, sha256: string): Promise<{ id: string } | null>;
  objectExists(path: string): Promise<boolean>;
  upload(path: string, bytes: Uint8Array, contentType: ContentType): Promise<void>;
  insertImage(row: ImageRow): Promise<{ id: string }>;
  claimTasks(kind: string, limit: number, leaseSeconds: number): Promise<Task[]>;
  finishTask(id: number, patch: { status: 'done' | 'failed' | 'skipped' | 'queued'; last_error?: string | null; result_ref?: string | null;
    next_attempt_at?: string; cost_units?: number }): Promise<void>;
  enqueue(rows: { roof_id: number; source_id: number; kind: string }[]): Promise<number>;
  charge(sku: string, n: number): Promise<boolean>;
  signedUrl(path: string, seconds: number): Promise<string>;
}

export type ImageRow = {
  roof_id: number; source_id: number; source_ref: string | null; storage_path: string; content_type: ContentType; bytes: number; sha256: string;
  width_px: number | null; height_px: number | null; gsd_m: number | null; center: string | null; captured_on: string | null;
  capture_precision: 'day' | 'month' | 'year' | 'unknown'; acquired_on: string; quality: 'high' | 'medium' | 'low' | null;
  licence_note: string | null; public_ok: boolean; retain_until: string | null;
};

export const sha256Hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function storagePathFor(sha: string, type: ContentType): string {
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('bad sha256');
  return `${sha.slice(0, 2)}/${sha}.${EXT[type]}`;
}

/** Content type from the file's own bytes (never trust a supplied name or header). */
export function sniffContentType(b: Uint8Array): ContentType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a))) return 'image/tiff';
  return null;
}

/** Pixel size for PNG and JPEG (others: null, recorded as unknown rather than guessed). */
export function imageSize(b: Uint8Array, type: ContentType): { width: number; height: number } | null {
  if (type === 'image/png' && b.length >= 24) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (type === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

/** Strip anything that looks like a key or token before an error is stored or logged. */
export function safeError(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e);
  return s.replace(/([?&](key|token|signature|sig|access_token)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\b(sb_secret_|sb_publishable_|AIza)[0-9A-Za-z_-]+/g, '[redacted]')
    .replace(/eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]+\.[0-9A-Za-z_-]+/g, '[redacted]').slice(0, 500);
}

export function backoff(attempts: number, now = Date.now()): string {
  const minutes = Math.min(2 ** Math.max(0, attempts - 1) * 5, 24 * 60); // 5, 10, 20, 40 ... capped at a day
  return new Date(now + minutes * 60_000).toISOString();
}

export type IngestImageInput = {
  roofId: number; sourceCode: string; bytes: Uint8Array; sourceRef?: string | null;
  capturedOn?: string | null; capturePrecision?: ImageRow['capture_precision']; gsdM?: number | null;
  center?: { lat: number; lng: number } | null; quality?: ImageRow['quality']; licenceNote?: string | null; publicOk?: boolean;
  acquiredOn?: string;
};
export type IngestImageResult = { status: 'stored' | 'duplicate'; id: string; path: string };

export async function ingestImage(store: ImageryStore, input: IngestImageInput): Promise<IngestImageResult> {
  const rule = sourceRule(input.sourceCode);
  if (!canStoreFiles(rule.code)) throw new Error(`${rule.code} does not allow storing image files`);
  if (!Number.isSafeInteger(input.roofId) || input.roofId < 0) throw new Error('bad roof id');   // roof_id 0 exists
  const b = input.bytes;
  if (!b?.length || b.length > MAX_IMAGE_BYTES) throw new Error('image empty or over 20 MB');
  const type = sniffContentType(b);
  if (!type) throw new Error('not a JPEG, PNG, WebP or TIFF image');
  if (input.capturedOn != null && !/^\d{4}-\d{2}-\d{2}$/.test(input.capturedOn)) throw new Error('capturedOn must be YYYY-MM-DD');
  if (input.center && !(Math.abs(input.center.lat) <= 90 && Math.abs(input.center.lng) <= 180)) throw new Error('bad centre');
  if (input.publicOk && !rule.publicDisplay && !input.licenceNote) throw new Error('public display needs a recorded consent/licence note');

  const sha = sha256Hex(b);
  const path = storagePathFor(sha, type);
  const existing = await store.findImage(input.roofId, sha);
  if (existing) return { status: 'duplicate', id: existing.id, path };

  if (!(await store.objectExists(path))) await store.upload(path, b, type);   // shared by any roof with the same bytes
  const acquired = input.acquiredOn ?? new Date().toISOString().slice(0, 10);
  const size = imageSize(b, type);
  const row: ImageRow = {
    roof_id: input.roofId, source_id: await store.sourceId(rule.code), source_ref: input.sourceRef ?? null, storage_path: path, content_type: type,
    bytes: b.length, sha256: sha, width_px: size?.width ?? null, height_px: size?.height ?? null, gsd_m: input.gsdM ?? null,
    center: input.center ? `SRID=4326;POINT(${input.center.lng} ${input.center.lat})` : null,
    captured_on: input.capturedOn ?? null, capture_precision: input.capturedOn ? (input.capturePrecision ?? 'day') : 'unknown',
    acquired_on: acquired, quality: input.quality ?? null, licence_note: input.licenceNote ?? null, public_ok: input.publicOk === true,
    retain_until: retainUntil(rule.code, acquired),
  };
  const { id } = await store.insertImage(row);
  return { status: 'stored', id, path };
}

export type TaskOutcome = { status: 'done' | 'skipped'; resultRef?: string; costUnits?: number };
export type RunSummary = { claimed: number; done: number; skipped: number; failed: number; deferred: number; stoppedBy: 'empty' | 'cap' | 'budget' | 'limit' };

/**
 * Process ready tasks of one kind in batches until none are left, the free-tier cap is reached,
 * the time budget is spent or maxTasks is hit. Each task's handler runs independently: one failure never stops the batch.
 */
export async function runTasks(store: ImageryStore, kind: string, handler: (t: Task) => Promise<TaskOutcome>,
  opts: { batch?: number; maxTasks?: number; budgetMs?: number; sku?: string; leaseSeconds?: number; now?: () => number } = {}): Promise<RunSummary> {
  const now = opts.now ?? Date.now;
  const end = now() + (opts.budgetMs ?? 100_000);
  const s: RunSummary = { claimed: 0, done: 0, skipped: 0, failed: 0, deferred: 0, stoppedBy: 'empty' };
  while (true) {
    if (opts.maxTasks != null && s.claimed >= opts.maxTasks) { s.stoppedBy = 'limit'; break; }
    if (now() >= end) { s.stoppedBy = 'budget'; break; }
    const want = Math.min(opts.batch ?? 25, opts.maxTasks != null ? opts.maxTasks - s.claimed : Infinity);
    const tasks = await store.claimTasks(kind, want, opts.leaseSeconds ?? 300);
    if (!tasks.length) { s.stoppedBy = 'empty'; break; }
    s.claimed += tasks.length;
    if (opts.sku && !(await store.charge(opts.sku, tasks.length))) {
      // Cap reached: put the claimed tasks back untouched (attempt not counted against them) and stop.
      for (const t of tasks) await store.finishTask(t.id, { status: 'queued', next_attempt_at: new Date(now()).toISOString() });
      s.deferred += tasks.length; s.stoppedBy = 'cap'; break;
    }
    for (const t of tasks) {
      try {
        const r = await handler(t);
        await store.finishTask(t.id, { status: r.status, result_ref: r.resultRef ?? null, last_error: null, cost_units: r.costUnits ?? (opts.sku ? 1 : 0) });
        s[r.status]++;
      } catch (e) {
        await store.finishTask(t.id, { status: 'failed', last_error: safeError(e), next_attempt_at: backoff(t.attempts, now()) });
        s.failed++;
      }
    }
  }
  return s;
}

/** Queue work for roofs; existing (roof, source, kind) tasks are left as they are. */
export async function enqueue(store: ImageryStore, roofIds: number[], sourceCode: string, kind: 'footprint' | 'image' | 'solar' | 'detection'): Promise<number> {
  const sid = await store.sourceId(sourceRule(sourceCode).code);
  const ids = [...new Set(roofIds.filter((n) => Number.isSafeInteger(n) && n >= 0))];
  let added = 0;
  for (let i = 0; i < ids.length; i += 500) added += await store.enqueue(ids.slice(i, i + 500).map((roof_id) => ({ roof_id, source_id: sid, kind })));
  return added;
}

/** A short-lived URL for one stored image, only when the image is cleared for public display. */
export async function publicImageUrl(store: ImageryStore, img: { storage_path: string; public_ok: boolean; status: string }): Promise<string | null> {
  if (!img.public_ok || img.status !== 'stored') return null;
  return store.signedUrl(img.storage_path, SIGNED_URL_SECONDS);
}
