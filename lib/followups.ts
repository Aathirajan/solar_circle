import 'server-only';
/**
 * Server-only data access for /booth/followups. Callers MUST have passed the
 * platform-admin gate first (page: getViewer().isAdmin; actions and export:
 * requirePlatformAdmin()). Reads through the service client; never selects
 * trial_shares.token. Requests are embedded through the
 * reservation_requests.trial_share_id foreign key (migration 13), so a page
 * of shares and their requests is ONE query (no per-share lookups).
 *
 * Relative imports on purpose: the Vitest config has no '@/' alias.
 */
import { db } from './supabase/admin';
import { isUuid } from './authz-pure';
import { PUBLIC_LEAD_COLUMNS, shareLeadIds, type PublicLeadRow } from './trial-public';
import {
  PAGE_SIZE, REQUEST_DETAIL_COLUMNS, REQUEST_EMBED, SCAN_CHUNK, SCAN_MAX, SHARE_DETAIL_COLUMNS, SHARE_LIST_COLUMNS,
  orderDetailLeads, pageRange, searchClause, summarize,
  type DetailLead, type FollowupFilter, type FollowupRequest, type FollowupShare, type FollowupSummary,
} from './followups-pure';

type Result<T> = ({ status: 'ok' } & T) | { status: 'error' };
const fail = (what: string, e: unknown): { status: 'error' } => {
  console.error(`${what} failed: ${e instanceof Error ? e.message : String(e)}`);
  return { status: 'error' };
};

/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST builder */
/** Shares query with filter + search applied. 'requested' uses an inner join on the embedded request. */
function sharesQuery(columns: string, filter: FollowupFilter, q: string, now: Date, count: boolean | 'head' = false) {
  const embed = filter === 'requested' ? `reservation_requests!inner(${REQUEST_EMBED})` : `reservation_requests(${REQUEST_EMBED})`;
  let query: any = db().from('trial_shares').select(`${columns}, ${embed}`,
    count === 'head' ? { count: 'exact', head: true } : count ? { count: 'exact' } : undefined);
  const nowIso = now.toISOString();
  if (filter === 'opened') query = query.gt('view_count', 0);
  if (filter === 'not_opened') query = query.eq('view_count', 0);
  if (filter === 'expired') query = query.lte('expires_at', nowIso);
  const or = searchClause(q);
  if (or) query = query.or(or);
  return query.order('created_at', { ascending: false }).order('id', { ascending: false });
}

/** Read every matching row in SCAN_CHUNK pages (bounded by SCAN_MAX). One round-trip per 1000 rows. */
async function scan<T>(make: () => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < SCAN_MAX; from += SCAN_CHUNK) {
    const { data, error } = await make().range(from, from + SCAN_CHUNK - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < SCAN_CHUNK) break;
  }
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Dashboard metrics over ALL shares (unfiltered). Only three small columns per share are read. */
export async function loadFollowupSummary(now: Date = new Date()): Promise<Result<{ summary: FollowupSummary }>> {
  try {
    const rows = await scan<Pick<FollowupShare, 'view_count' | 'expires_at' | 'reservation_requests'>>(() =>
      db().from('trial_shares').select('view_count, expires_at, reservation_requests(id)').order('created_at', { ascending: false }).order('id', { ascending: false }));
    return { status: 'ok', summary: summarize(rows, now) };
  } catch (e) { return fail('followup summary', e); }
}

/** One page of shares (newest first) with their request, plus the total matching count. */
export async function listFollowups(p: { filter: FollowupFilter; q: string; page: number }, now: Date = new Date()):
  Promise<Result<{ rows: FollowupShare[]; count: number }>> {
  try {
    const [from, to] = pageRange(p.page, PAGE_SIZE);
    const { data, error, count } = await sharesQuery(SHARE_LIST_COLUMNS, p.filter, p.q, now, true).range(from, to);
    // PGRST103: the page starts past the last match (bookmark, shrunk result
    // set). Not a failure: count the same filtered query and return no rows, so
    // the page can offer a way back. The requested page is left as asked.
    if (error?.code === 'PGRST103') {
      const head = await sharesQuery(SHARE_LIST_COLUMNS, p.filter, p.q, now, 'head');
      if (head.error) throw new Error(head.error.message);
      return { status: 'ok', rows: [], count: head.count ?? 0 };
    }
    if (error) throw new Error(error.message);
    return { status: 'ok', rows: (data ?? []) as FollowupShare[], count: count ?? 0 };
  } catch (e) { return fail('followup list', e); }
}

/** Every share matching the filter and search (for CSV), not just the visible page. */
export async function scanFollowups(p: { filter: FollowupFilter; q: string }, now: Date = new Date()): Promise<Result<{ rows: FollowupShare[] }>> {
  try {
    return { status: 'ok', rows: await scan<FollowupShare>(() => sharesQuery(SHARE_LIST_COLUMNS, p.filter, p.q, now)) };
  } catch (e) { return fail('followup export', e); }
}

export type FollowupDetail = { share: FollowupShare; leads: DetailLead[]; request: FollowupRequest | null };

/** One share, its leads in stored order (missing records kept as empty slots), and its request. Three queries. */
export async function getFollowupDetail(id: string): Promise<Result<{ detail: FollowupDetail }> | { status: 'not_found' }> {
  if (!isUuid(id)) return { status: 'not_found' };
  try {
    const { data: share, error } = await db().from('trial_shares').select(SHARE_DETAIL_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!share) return { status: 'not_found' };
    const s = share as unknown as FollowupShare;
    const ids = shareLeadIds(s.lead_ids);
    const [leads, req] = await Promise.all([
      ids.length ? db().from('app_leads').select(PUBLIC_LEAD_COLUMNS.join(', ')).in('lead_id', ids) : Promise.resolve({ data: [], error: null }),
      db().from('reservation_requests').select(REQUEST_DETAIL_COLUMNS).eq('trial_share_id', id).order('created_at', { ascending: true }).limit(1),
    ]);
    if (leads.error) throw new Error(leads.error.message);
    if (req.error) throw new Error(req.error.message);
    return {
      status: 'ok',
      detail: {
        share: s,
        leads: orderDetailLeads(s.lead_ids, (leads.data ?? []) as unknown as PublicLeadRow[], s.pincode),
        request: ((req.data ?? []) as unknown as FollowupRequest[])[0] ?? null,
      },
    };
  } catch (e) { return fail('followup detail', e); }
}
