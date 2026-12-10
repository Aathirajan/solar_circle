/**
 * Open Buildings v3 footprint import, driven by roof_ingest_tasks so it is idempotent, resumable and auditable.
 * One task per roof (kind 'footprint', source open_buildings_v3). For each claimed roof:
 *   - no Open Buildings row with its plus code      -> skipped 'not_found'
 *   - more than one row with its plus code           -> skipped 'ambiguous'   (never guessed)
 *   - area or centre disagrees with our roof record  -> skipped '<reason>'    (never written)
 *   - stored footprint already from a newer version  -> skipped 'newer_exists'
 *   - any footprint already stored for the roof      -> skipped 'exists'        (insert-only: never overwritten)
 *   - otherwise insert into roof_footprints          -> done 'footprint'
 * These are BUILDING FOOTPRINTS detected by Google's model from imagery up to May 2023, not surveyed rooftop boundaries.
 */
import { runTasks, type ImageryStore, type RunSummary } from './ingest';
import { OB_VERSION, checkAgainstRoof, notOlder, toMultiPolygonEwkt, type FootprintRow, type ObRow } from './open-buildings';

export type FootprintDeps = {
  roof(roofId: number): Promise<{ lat: number; lng: number; area_m2: number | null; plus_code: string | null } | null>;
  existingVersion(roofId: number): Promise<string | null>;
  /** Insert-only. Resolves 'exists' when the roof already has a footprint (left untouched); throws on any other failure. */
  insertFootprint(row: FootprintRow): Promise<'inserted' | 'exists'>;
};

export async function importFootprints(store: ImageryStore, deps: FootprintDeps, obByCode: Map<string, ObRow[]>,
  opts: { batch?: number; budgetMs?: number; maxTasks?: number } = {}): Promise<RunSummary & { reasons: Record<string, number> }> {
  const sourceId = await store.sourceId('open_buildings_v3');
  const reasons: Record<string, number> = {};
  const skip = (r: string) => { reasons[r] = (reasons[r] ?? 0) + 1; return { status: 'skipped' as const, resultRef: r }; };
  const summary = await runTasks(store, 'footprint', async (t) => {
    const roof = await deps.roof(t.roof_id);
    if (!roof?.plus_code) return skip('no_plus_code');
    const hits = obByCode.get(roof.plus_code.trim().toUpperCase()) ?? [];
    if (hits.length === 0) return skip('not_found');
    if (hits.length > 1) return skip('ambiguous');
    const ob = hits[0];
    const check = checkAgainstRoof(ob, roof);
    if (!check.ok) return skip(check.reason);
    if (!notOlder(OB_VERSION, await deps.existingVersion(t.roof_id))) return skip('newer_exists');
    const written = await deps.insertFootprint({ roof_id: t.roof_id, footprint: toMultiPolygonEwkt(ob.wkt)!, area_m2: Math.round(ob.areaM2 * 100) / 100,
      confidence: ob.confidence, plus_code: ob.plusCode, source_id: sourceId, source_version: OB_VERSION });
    if (written === 'exists') return skip('exists');
    reasons.imported = (reasons.imported ?? 0) + 1;
    return { status: 'done', resultRef: 'footprint', costUnits: 0 };
  }, { batch: opts.batch ?? 100, budgetMs: opts.budgetMs ?? 3_600_000, maxTasks: opts.maxTasks });
  return { ...summary, reasons };
}
