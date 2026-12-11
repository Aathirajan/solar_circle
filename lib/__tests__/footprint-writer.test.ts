import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/** In-memory stand-in for public.roof_footprints: primary key on roof_id, Postgres-shaped errors.
 * It exposes ONLY insert/select: any upsert/update/delete from the writer would throw. */
type PgErr = { code: string; message: string; details: string | null };
const table = new Map<number, Record<string, unknown>>();
const calls: string[] = [];
let failNext: PgErr | null = null;
const fakeClient = {
  from(name: string) {
    expect(name).toBe('roof_footprints');
    return {
      async insert(row: Record<string, unknown>) {
        calls.push('insert');
        if (failNext) { const error = failNext; failNext = null; return { data: null, error }; }
        const id = row.roof_id as number;
        if (table.has(id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "roof_footprints_pkey"', details: `Key (roof_id)=(${id}) already exists.` } };
        }
        table.set(id, { ...row });
        return { data: null, error: null };
      },
    };
  },
};
vi.mock('../supabase/admin', () => ({ db: () => fakeClient }));

const { supabaseFootprintDeps, isExistingFootprintConflict } = await import('../imagery/supabase-store');

const SQ_A = 'SRID=4326;MULTIPOLYGON(((77.819 12.751,77.8195 12.751,77.8195 12.7514,77.819 12.7514,77.819 12.751)))';
const SQ_B = 'SRID=4326;MULTIPOLYGON(((77.82 12.76,77.83 12.76,77.83 12.77,77.82 12.77,77.82 12.76)))';
const row = (o: Record<string, unknown> = {}) => ({ roof_id: 7, footprint: SQ_A, area_m2: 4783.2, confidence: 0.97, plus_code: '7J4VQRQ9+F2XX', source_id: 1, source_version: 'v3', ...o });

describe('footprint writer is insert-only', () => {
  beforeEach(() => { table.clear(); calls.length = 0; failNext = null; });

  it('first insert succeeds and stores provenance unchanged', async () => {
    expect(await supabaseFootprintDeps().insertFootprint(row())).toBe('inserted');
    expect(table.get(7)).toMatchObject({ footprint: SQ_A, area_m2: 4783.2, confidence: 0.97, plus_code: '7J4VQRQ9+F2XX', source_id: 1, source_version: 'v3' });
    expect(table.get(7)!.acquired_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a repeated identical insert reports exists and creates no duplicate', async () => {
    const w = supabaseFootprintDeps();
    expect(await w.insertFootprint(row())).toBe('inserted');
    expect(await w.insertFootprint(row())).toBe('exists');
    expect(table.size).toBe(1);
    expect(calls).toEqual(['insert', 'insert']);
  });

  it('conflicting geometry or metadata can never overwrite an existing footprint', async () => {
    const w = supabaseFootprintDeps();
    await w.insertFootprint(row());
    const before = { ...table.get(7) };
    expect(await w.insertFootprint(row({ footprint: SQ_B, area_m2: 999, confidence: 0.5, source_version: 'v4', plus_code: 'XXXX' }))).toBe('exists');
    expect(table.get(7)).toEqual(before);
  });

  it('genuine database errors are thrown, never reported as exists', async () => {
    const w = supabaseFootprintDeps();
    const cases: PgErr[] = [
      { code: '23514', message: 'new row violates check constraint "roof_footprints_valid"', details: null },        // invalid geometry
      { code: '23503', message: 'insert or update on table "roof_footprints" violates foreign key constraint', details: null },
      { code: '42P01', message: 'relation "public.roof_footprints" does not exist', details: null },
      { code: '23505', message: 'duplicate key value violates unique constraint "some_other_unique"', details: null }, // not the roof_id key
      { code: '', message: 'TypeError: fetch failed', details: null },                                                 // network
    ];
    for (const e of cases) {
      failNext = e;
      await expect(w.insertFootprint(row()), e.message).rejects.toThrow(/roof_footprints insert:/);
    }
    expect(table.size).toBe(0);
  });

  it('classifies only the roof_id primary-key conflict as an existing footprint', () => {
    expect(isExistingFootprintConflict({ code: '23505', message: 'duplicate key value violates unique constraint "roof_footprints_pkey"' })).toBe(true);
    expect(isExistingFootprintConflict({ code: '23505', message: 'duplicate key', details: 'roof_footprints_pkey' })).toBe(true);
    expect(isExistingFootprintConflict({ code: '23505', message: 'violates unique constraint "x"' })).toBe(false);
    expect(isExistingFootprintConflict({ code: '23514', message: 'roof_footprints_pkey' })).toBe(false);
    expect(isExistingFootprintConflict(null)).toBe(false);
  });

  it('source uses insert, never upsert/update/delete, for roof_footprints', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, '../imagery/supabase-store.ts'), 'utf8');
    const block = src.slice(src.indexOf('async insertFootprint'), src.indexOf('const BUCKET'));
    expect(block).toContain(".from('roof_footprints').insert(");
    expect(block).not.toMatch(/\.(upsert|update|delete)\(/);
  });
});
