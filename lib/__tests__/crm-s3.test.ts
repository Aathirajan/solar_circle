import { describe, expect, it } from 'vitest';
import { CRM_STAGES } from '../crm-stages';
import { filterLeads, groupLeadsByStage } from '../../app/crm/pipeline/helpers';

const rows = [
  { id: 'a1', stage: 'new', owner_id: 'u1', created_at: null },
  { id: 'a2', stage: 'contacted', owner_id: 'u2', created_at: null },
  { id: 'a3', stage: 'new', owner_id: null, created_at: null },
  { id: 'a4', stage: 'won', owner_id: 'u1', created_at: null },
];

describe('groupLeadsByStage', () => {
  it('returns one bucket per CRM stage in CRM_STAGES order', () => {
    const groups = groupLeadsByStage(rows);
    expect(Object.keys(groups)).toEqual([...CRM_STAGES]);
    expect(groups.new.map((r) => r.id)).toEqual(['a1', 'a3']);
    expect(groups.contacted.map((r) => r.id)).toEqual(['a2']);
    expect(groups.won.map((r) => r.id)).toEqual(['a4']);
    expect(groups.lost).toEqual([]);
  });

  it('excludes rows with unknown stages instead of inventing a column', () => {
    const groups = groupLeadsByStage([...rows, { id: 'zz', stage: 'pursuing', owner_id: null, created_at: null }]);
    expect(Object.keys(groups)).toEqual([...CRM_STAGES]);
    expect(Object.values(groups).flat().some((r) => r.id === 'zz')).toBe(false);
  });

  it('groups an empty list into empty buckets', () => {
    const groups = groupLeadsByStage([]);
    expect(Object.values(groups).every((b) => b.length === 0)).toBe(true);
  });
});

describe('filterLeads', () => {
  it('passes everything through with an empty filter', () => {
    expect(filterLeads(rows, {}, 'u1').map((r) => r.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
  });

  it('filters by stage, with "all" as no-op', () => {
    expect(filterLeads(rows, { stage: 'new' }, 'u1').map((r) => r.id)).toEqual(['a1', 'a3']);
    expect(filterLeads(rows, { stage: 'all' }, 'u1')).toHaveLength(4);
  });

  it('keeps only rows owned by the actor when mine is set', () => {
    expect(filterLeads(rows, { mine: true }, 'u1').map((r) => r.id)).toEqual(['a1', 'a4']);
    expect(filterLeads(rows, { mine: true }, 'nobody')).toEqual([]);
  });

  it('matches q case-insensitively against the haystack', () => {
    const withNames = rows.map((r) => ({ ...r, contact_name: r.id === 'a1' ? 'Asha Solar' : '' }));
    const haystack = (r: (typeof withNames)[number]) => `${r.id} ${r.contact_name}`;
    expect(filterLeads(withNames, { q: 'ASHA' }, 'u1', haystack).map((r) => r.id)).toEqual(['a1']);
    expect(filterLeads(withNames, { q: '  ' }, 'u1', haystack)).toHaveLength(4);
  });

  it('combines stage + mine + q', () => {
    expect(filterLeads(rows, { stage: 'new', mine: true, q: 'a1' }, 'u1').map((r) => r.id)).toEqual(['a1']);
    expect(filterLeads(rows, { stage: 'won', mine: true, q: 'a1' }, 'u1')).toEqual([]);
  });
});
