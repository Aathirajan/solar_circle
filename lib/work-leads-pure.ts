/**
 * One list of leads to work: every lead in the pincodes a person holds, joined to what
 * their CRM knows about it. Pure and unit-tested; reads live in ./work-leads.
 */
import { bucketFollowup } from '../app/crm/_components/activity/followups';
import { isCrmStage, isTerminalStage, type CrmMe, type CrmStage } from './crm-stages';
import type { CallSummary } from './crm-solar';

/** A lead in a pincode the viewer holds. */
export type PinLead = { lead_id: number; enterprise_name: string | null; pincode: string; corporation: string | null; planning_kwp: number | null;
  roof_sqft: number | null; satellite_grade: string | null; google_status: string | null };
/** A lead already in the CRM. */
export type CrmLead = { id: string; facilityId: number | null; name: string; pincode: string | null; stage: string; ownerId: string | null; hasContact: boolean;
  contactName: string | null; contactPhone: string | null; value: number | null; closeOn: string | null; interest: string | null; createdAt: string | null };
/** Saved to the CRM before one-step calling existed, and never started. */
export type SavedLead = { facilityId: number; name: string; pincode: string | null; assignedTo: string | null };

export type WorkLead = {
  key: string;
  /** Null until the first call or status change puts it in the CRM. */
  leadId: string | null;
  facilityId: number | null;
  name: string; pincode: string | null; place: string | null; stage: CrmStage;
  /** Undefined while nobody has started it. */
  ownerId: string | null | undefined;
  hasContact: boolean; hasDeal: boolean; contactName: string | null; contactPhone: string | null;
  value: number | null; interest: string | null; kwp: number | null; sqft: number | null;
  /** Why a new lead is probably not worth a first call, from our own checks. */
  skip: string | null;
  /** We hold a number, so it can be called from the list. */
  callable: boolean;
  calls: CallSummary | null; due: string | null; createdAt: string | null;
};

const skipReason = (p: PinLead): string | null =>
  p.satellite_grade === 'Already solar' ? 'Has solar already' : p.satellite_grade === 'Not a target' ? 'Roof not suitable'
    : p.google_status === 'CLOSED_PERMANENTLY' ? 'Closed on Google Maps' : null;

export function mergeLeads(pins: PinLead[], crm: CrmLead[], saved: SavedLead[], calls: Map<string, CallSummary>, due: Map<string, string>, withPhone: ReadonlySet<number> = new Set()): WorkLead[] {
  const byFacility = new Map(pins.map((p) => [Number(p.lead_id), p]));
  const taken = new Set<number>();
  const out: WorkLead[] = [];
  for (const c of crm) {
    if (!isCrmStage(c.stage)) continue;
    // Two CRM records for one company (an archived one was started again) both stay visible.
    if (c.facilityId != null) taken.add(c.facilityId);
    const p = c.facilityId != null ? byFacility.get(c.facilityId) : undefined;
    out.push({ key: c.id, leadId: c.id, facilityId: c.facilityId, name: c.name, pincode: p?.pincode ?? c.pincode, place: p?.corporation ?? null, stage: c.stage, ownerId: c.ownerId,
      hasContact: c.hasContact, hasDeal: c.value != null && !!c.closeOn, contactName: c.contactName, contactPhone: c.contactPhone, value: c.value, interest: c.interest,
      kwp: p?.planning_kwp ?? null, sqft: p?.roof_sqft ?? null, skip: p ? skipReason(p) : null, callable: !!c.contactPhone || (!!p && withPhone.has(Number(p.lead_id))), calls: calls.get(c.id) ?? null, due: due.get(c.id) ?? null, createdAt: c.createdAt });
  }
  const savedBy = new Map(saved.map((s) => [s.facilityId, s]));
  const fresh = (facilityId: number, name: string, pincode: string | null, p?: PinLead): WorkLead => ({ key: `f${facilityId}`, leadId: null, facilityId, name, pincode, place: p?.corporation ?? null,
    stage: 'new', ownerId: savedBy.has(facilityId) ? savedBy.get(facilityId)!.assignedTo : undefined, hasContact: false, hasDeal: false, contactName: null, contactPhone: null, value: null, interest: null,
    kwp: p?.planning_kwp ?? null, sqft: p?.roof_sqft ?? null, skip: p ? skipReason(p) : null, callable: !!p && withPhone.has(facilityId), calls: null, due: null, createdAt: null });
  for (const p of pins) {
    const id = Number(p.lead_id);
    if (taken.has(id)) continue;
    taken.add(id);
    out.push(fresh(id, p.enterprise_name?.trim() || 'Name not on Udyam', p.pincode, p));
  }
  // Saved in a pincode whose seat has since ended: still theirs to see.
  for (const s of saved) if (!taken.has(s.facilityId)) { taken.add(s.facilityId); out.push(fresh(s.facilityId, s.name, s.pincode)); }
  return out;
}

/** Managers work every lead; members the ones assigned to them and the ones nobody has started. */
export const canWork = (l: Pick<WorkLead, 'ownerId'>, me: CrmMe) => me.manager || l.ownerId === undefined || l.ownerId === me.userId;
/** Leads that are this person's to act on today: their own, unassigned ones they may take, and new ones. */
const isMine = (l: WorkLead, me: CrmMe) => l.ownerId === undefined || l.ownerId === me.userId || (me.manager && l.ownerId === null);

export const isDue = (l: Pick<WorkLead, 'due' | 'stage'>, now = Date.now()) => l.stage !== 'lost' && ['overdue', 'due-today'].includes(bucketFollowup(l.due, now));
/** Biggest roofs first, after putting those we can call straight away ahead of those that need a look-up. */
const byRoof = (a: WorkLead, b: WorkLead) => Number(b.callable) - Number(a.callable) || (b.kwp ?? 0) - (a.kwp ?? 0) || a.name.localeCompare(b.name);

export type Queue = { due: WorkLead[]; retry: WorkLead[]; fresh: WorkLead[] };
/** Today's work: promised follow-ups, then people not reached yet, then new companies with the biggest roofs. A lead is in one group only. */
export function buildQueue(leads: WorkLead[], me: CrmMe, everyone: boolean, now = Date.now()): Queue {
  const pool = leads.filter((l) => everyone || isMine(l, me));
  const due = pool.filter((l) => isDue(l, now)).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : byRoof(a, b)));
  const open = pool.filter((l) => !isDue(l, now) && !l.due && !isTerminalStage(l.stage));
  return {
    due,
    retry: open.filter((l) => l.calls && !l.calls.spoke).sort((a, b) => ((a.calls!.lastAt ?? '') < (b.calls!.lastAt ?? '') ? -1 : 1)),
    fresh: open.filter((l) => !l.calls && l.stage === 'new' && !l.skip).sort(byRoof),
  };
}

export type LeadFilter = { q?: string; pincode?: string; stage?: string; mine?: boolean; interest?: string; calls?: string };
export function filterWork(leads: WorkLead[], f: LeadFilter, me: CrmMe, now = Date.now()): WorkLead[] {
  const q = (f.q ?? '').trim().toLowerCase(), digits = q.replace(/\D/g, '');
  return leads.filter((l) => (!f.stage || l.stage === f.stage) && (!f.pincode || l.pincode === f.pincode) && (!f.interest || l.interest === f.interest)
    && (!f.mine || l.ownerId === me.userId)
    && (f.calls !== 'none' || !l.calls) && (f.calls !== 'unreached' || (!!l.calls && !l.calls.spoke)) && (f.calls !== 'due' || isDue(l, now))
    && (!q || `${l.name} ${l.contactName ?? ''} ${l.pincode ?? ''} ${l.place ?? ''}`.toLowerCase().includes(q) || (digits.length >= 4 && (l.contactPhone ?? '').replace(/\D/g, '').includes(digits))));
}
/** Whole list: follow-ups due, then leads in progress (latest call first), then new ones by roof, then the unlikely and finished ones. */
export function sortWork(leads: WorkLead[], now = Date.now()): WorkLead[] {
  const rank = (l: WorkLead) => (isDue(l, now) ? 0 : isTerminalStage(l.stage) ? 4 : l.calls || l.stage !== 'new' ? 1 : l.skip ? 3 : 2);
  return [...leads].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? (a.due! < b.due! ? -1 : 1) : rank(a) === 1 ? ((b.calls?.lastAt ?? b.createdAt ?? '') > (a.calls?.lastAt ?? a.createdAt ?? '') ? 1 : -1) : byRoof(a, b)));
}

export const PAGE_SIZE = 50;
export function pageOf<T>(rows: T[], raw: string | undefined, size = PAGE_SIZE): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(raw)) || 1));
  return { rows: rows.slice((page - 1) * size, page * size), page, pages };
}

export type SeatRow = { pincode: string; ends_on: string | null; price_monthly: number | null };
export type SeatNotice = { pincode: string; trial: boolean; endsOn: string; ended: boolean };
/** Seats to remind about: ending within a week, or ended in the last two. A later seat on the same pincode cancels the reminder. */
export function seatNotices(seats: SeatRow[], today: string): SeatNotice[] {
  const shift = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const last = new Map<string, SeatRow>();
  for (const s of seats) { const c = last.get(s.pincode); if (!c || (c.ends_on !== null && (s.ends_on === null || s.ends_on > c.ends_on))) last.set(s.pincode, s); }
  return [...last.values()].filter((s) => s.ends_on !== null && s.ends_on <= shift(7) && s.ends_on >= shift(-14))
    .map((s) => ({ pincode: s.pincode, trial: !s.price_monthly, endsOn: s.ends_on!, ended: s.ends_on! < today })).sort((a, b) => a.endsOn.localeCompare(b.endsOn));
}
