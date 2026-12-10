/**
 * Founder follow-up dashboard rules (/booth/followups). Dependency-free so
 * metric definitions, status classification, filter/search parsing,
 * ordering and CSV safety are all unit-testable.
 *
 * Definitions (stated once, used everywhere):
 *  - opened: view_count > 0. view_count counts page opens (link-preview bots
 *    excluded), NOT unique visitors.
 *  - expired: expires_at <= now.
 *  - request received: a reservation_requests row with this trial_share_id
 *    exists (migration 13's unique index allows at most one per share).
 */
import { shareLeadIds, type PublicLeadRow } from './trial-public';

export const FOLLOWUP_FILTERS = ['all', 'opened', 'not_opened', 'requested', 'expired'] as const;
export type FollowupFilter = (typeof FOLLOWUP_FILTERS)[number];
export const FILTER_LABELS: Record<FollowupFilter, string> = {
  all: 'All shares', opened: 'Opened', not_opened: 'Not opened', requested: 'Request received', expired: 'Expired',
};
export const PAGE_SIZE = 25;
/** Rows per database round-trip when scanning for metrics or export. */
export const SCAN_CHUNK = 1000;
/** Hard cap on scanned rows (50 chunks) so one request can never run away. */
export const SCAN_MAX = 50_000;
export const TRIAGE_STATUSES = ['new', 'contacted', 'won', 'lost'] as const;

/** Share columns the dashboard may read. Deliberately excludes `token`. */
export const SHARE_LIST_COLUMNS = 'id, created_at, company, contact_name, phone, pincode, lead_ids, substitute_note, view_count, first_opened_at, last_opened_at, expires_at';
export const SHARE_DETAIL_COLUMNS = `${SHARE_LIST_COLUMNS}, sent_by`;
/** Embedded request columns (one-to-many through reservation_requests.trial_share_id). */
export const REQUEST_EMBED = 'id, status, source, company, contact_name, phone, message, created_at';
export const REQUEST_DETAIL_COLUMNS = 'id, status, source, company, contact_name, phone, email, message, pincode, seat, created_at';

export type FollowupRequest = {
  id: string; status: string | null; source: string | null; company: string | null; contact_name: string | null;
  phone: string | null; message: string | null; created_at: string; email?: string | null; pincode?: string | null; seat?: string | null;
};
export type FollowupShare = {
  id: string; created_at: string; company: string | null; contact_name: string | null; phone: string; pincode: string;
  lead_ids: unknown; substitute_note: string | null; view_count: number | null; first_opened_at: string | null;
  last_opened_at: string | null; expires_at: string; sent_by?: string | null;
  reservation_requests?: FollowupRequest[] | null;
};
export type ReservationState = 'requested' | 'expired_no_request' | 'not_requested';
export const RESERVATION_LABELS: Record<ReservationState, string> = {
  requested: 'Request received', expired_no_request: 'Expired without a request', not_requested: 'Not requested',
};

export type FollowupParams = { filter: FollowupFilter; q: string; page: number };

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** URL search params → validated dashboard params. Unknown filters fall back to 'all'; page >= 1. */
export function parseFollowupParams(sp: Record<string, unknown>): FollowupParams {
  const f = String(one(sp.f) ?? '');
  const filter = (FOLLOWUP_FILTERS as readonly string[]).includes(f) ? (f as FollowupFilter) : 'all';
  const q = String(one(sp.q) ?? '').slice(0, 100);
  const n = Number(one(sp.page));
  const page = Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
  return { filter, q, page };
}

/** Query string for a dashboard URL (omits defaults). */
export function followupQuery(p: Partial<FollowupParams>): string {
  const u = new URLSearchParams();
  if (p.filter && p.filter !== 'all') u.set('f', p.filter);
  if (p.q && p.q.trim()) u.set('q', p.q.trim());
  if (p.page && p.page > 1) u.set('page', String(p.page));
  const s = u.toString();
  return s ? `?${s}` : '';
}

/**
 * Free text → a term safe to embed in a PostgREST or() filter: letters,
 * digits, spaces, '&' and apostrophes only. Commas, parentheses, dots,
 * quotes and the LIKE wildcards % _ * are removed so the visitor can never
 * add filter clauses or wildcards. Null when nothing usable remains.
 */
export function sanitizeSearch(q: string): string | null {
  const t = q.normalize('NFKC').replace(/[^\p{L}\p{N} &']/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return t.length >= 2 ? t : null;
}

/** or() clause for company / contact / pincode / phone. Phone matches on digits only. */
export function searchClause(q: string): string | null {
  const term = sanitizeSearch(q);
  if (!term) return null;
  const parts = [`company.ilike.%${term}%`, `contact_name.ilike.%${term}%`];
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 3) {
    parts.push(`pincode.ilike.%${digits.slice(0, 6)}%`);
    // Stored phones are 91XXXXXXXXXX; a typed 0- or 91-prefixed number still matches its last 10 digits.
    parts.push(`phone.ilike.%${digits.length > 10 ? digits.slice(-10) : digits}%`);
  }
  return parts.join(',');
}

/** Inclusive PostgREST range for a 1-based page. */
export function pageRange(page: number, size = PAGE_SIZE): [number, number] {
  const from = (Math.max(1, page) - 1) * size;
  return [from, from + size - 1];
}
export function totalPages(count: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, count) / size));
}

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);
export const isExpired = (s: Pick<FollowupShare, 'expires_at'>, now: Date) => !(ms(s.expires_at) > now.getTime());
export const isOpened = (s: Pick<FollowupShare, 'view_count'>) => (s.view_count ?? 0) > 0;
export const requestOf = (s: Pick<FollowupShare, 'reservation_requests'>): FollowupRequest | null => (s.reservation_requests ?? [])[0] ?? null;

/** Request received wins over expiry: a request made in time stays a request after the link expires. */
export function classifyReservation(s: Pick<FollowupShare, 'expires_at' | 'reservation_requests'>, now: Date): ReservationState {
  if (requestOf(s)) return 'requested';
  return isExpired(s, now) ? 'expired_no_request' : 'not_requested';
}

export type FollowupSummary = {
  total: number; opened: number; notOpened: number; views: number; requests: number; expired: number; active: number;
};
export function summarize(rows: Pick<FollowupShare, 'view_count' | 'expires_at' | 'reservation_requests'>[], now: Date): FollowupSummary {
  const s: FollowupSummary = { total: 0, opened: 0, notOpened: 0, views: 0, requests: 0, expired: 0, active: 0 };
  for (const r of rows) {
    s.total++;
    const v = Math.max(0, Math.trunc(Number(r.view_count) || 0));
    s.views += v;
    if (v > 0) s.opened++; else s.notOpened++;
    if (requestOf(r)) s.requests++;
    if (isExpired(r, now)) s.expired++; else s.active++;
  }
  return s;
}

export const leadCount = (s: Pick<FollowupShare, 'lead_ids'>) => shareLeadIds(s.lead_ids).length;
export const hasNearby = (s: Pick<FollowupShare, 'substitute_note'>) => !!(s.substitute_note && s.substitute_note.trim());

/** 919840012345 → "+91 98400 12345"; anything else → "+<digits>"; empty → "". Display only. */
export function formatPhone(p: string | null | undefined): string {
  const d = String(p ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (/^91\d{10}$/.test(d)) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return `+${d}`;
}

const IST = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const IST_FULL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
/** "8 Dec, 14:05" in India time; "—" when absent or invalid. */
export function shortTime(iso: string | null | undefined): string {
  const t = ms(iso);
  return Number.isFinite(t) ? IST.format(t) : '—';
}
/** "2026-12-08 14:05" in India time for CSV (sortable); "" when absent. */
export function csvTime(iso: string | null | undefined): string {
  const t = ms(iso);
  return Number.isFinite(t) ? IST_FULL.format(t).replace(',', '') : '';
}

export type DetailLead = { leadId: number; row: PublicLeadRow | null; nearby: boolean };
/** Share leads in exactly the stored order; a missing record keeps its slot (row null). Foreign rows are ignored. */
export function orderDetailLeads(rawIds: unknown, rows: PublicLeadRow[], sharePincode: string): DetailLead[] {
  const byId = new Map<number, PublicLeadRow>();
  for (const r of rows) { const id = Number(r.lead_id); if (!byId.has(id)) byId.set(id, r); }
  return shareLeadIds(rawIds).map((id) => {
    const row = byId.get(id) ?? null;
    return { leadId: id, row, nearby: !!row && row.pincode !== sharePincode };
  });
}

/* ---------------------------------------------------------------- CSV */

/**
 * One CSV cell. Formula-injection guard: a value starting with = + - @
 * (or tab / carriage return, which some spreadsheets also treat as formula
 * starters) is prefixed with an apostrophe. Quoted when it contains a
 * quote, comma or line break; embedded quotes are doubled (RFC 4180).
 */
export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(',');

/** Export columns. No token, no public URL, no internal share/request/lead ids. */
export const FOLLOWUP_CSV_HEADER = [
  'created_ist', 'epc_company', 'contact_name', 'whatsapp', 'pincode', 'lead_count', 'nearby_substitution',
  'view_count', 'first_opened_ist', 'last_opened_ist', 'expires_ist', 'link_status', 'reservation',
  'request_status', 'request_source', 'request_received_ist', 'request_company', 'request_contact', 'request_phone', 'request_notes',
] as const;

/** Phones go to CSV as plain digits (91XXXXXXXXXX): a leading + would trip the formula guard. */
const digits = (p: string | null | undefined) => String(p ?? '').replace(/\D/g, '');

export function followupCsvRow(s: FollowupShare, now: Date): unknown[] {
  const r = requestOf(s);
  return [
    csvTime(s.created_at), s.company ?? '', s.contact_name ?? '', digits(s.phone), s.pincode, leadCount(s),
    hasNearby(s) ? 'yes' : 'no', Math.max(0, Number(s.view_count) || 0), csvTime(s.first_opened_at), csvTime(s.last_opened_at),
    csvTime(s.expires_at), isExpired(s, now) ? 'expired' : 'active', RESERVATION_LABELS[classifyReservation(s, now)],
    r?.status ?? '', r?.source ?? '', csvTime(r?.created_at), r?.company ?? '', r?.contact_name ?? '', digits(r?.phone), r?.message ?? '',
  ];
}

/** Whole CSV document (header + rows), CRLF line endings, UTF-8 BOM so Excel reads Tamil/accents correctly. */
export function followupsCsv(rows: FollowupShare[], now: Date): string {
  return '﻿' + [csvLine([...FOLLOWUP_CSV_HEADER]), ...rows.map((s) => csvLine(followupCsvRow(s, now)))].join('\r\n') + '\r\n';
}
