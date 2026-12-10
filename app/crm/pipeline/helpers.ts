/**
 * S3 pipeline pure helpers. No I/O, no framework imports — only the pure
 * stage mirror from lib/crm-stages. Safe for server components and unit
 * tests. Transition TRUTH stays in the `crm_set_stage` RPC; these helpers
 * only arrange already-fetched rows for display.
 */
import { CRM_STAGES, isCrmStage, type CrmStage } from '../../../lib/crm-stages';

export type S3Lead = {
  id: string;
  stage: string;
  owner_id: string | null;
  created_at: string | null;
};

/**
 * Group rows into one bucket per CRM stage, in CRM_STAGES order. Rows with
 * an unknown stage are excluded (defensive: the DB check constraint should
 * prevent them, and the UI must never invent a column for one).
 */
export function groupLeadsByStage<T extends { stage: string }>(leads: T[]): Record<CrmStage, T[]> {
  const groups = {} as Record<CrmStage, T[]>;
  for (const s of CRM_STAGES) groups[s] = [];
  for (const lead of leads) {
    if (isCrmStage(lead.stage)) groups[lead.stage].push(lead);
  }
  return groups;
}

export type S3LeadFilter = {
  /** Stage slug, or 'all'/undefined for no stage filtering. */
  stage?: string;
  /** When true, keep only rows owned by `actorId`. */
  mine?: boolean;
  /** Free-text substring match against `haystack(row)`. */
  q?: string;
};

/**
 * Filter already-fetched lead rows. `haystack` selects the searchable text
 * (defaults to the row id); matching is case-insensitive substring.
 */
export function filterLeads<T extends { id: string; stage: string; owner_id: string | null }>(
  leads: T[],
  filter: S3LeadFilter,
  actorId: string,
  haystack: (row: T) => string = (row) => row.id,
): T[] {
  const q = (filter.q ?? '').trim().toLowerCase();
  return leads.filter((row) => {
    if (filter.stage && filter.stage !== 'all' && row.stage !== filter.stage) return false;
    if (filter.mine && row.owner_id !== actorId) return false;
    if (q && !haystack(row).toLowerCase().includes(q)) return false;
    return true;
  });
}
