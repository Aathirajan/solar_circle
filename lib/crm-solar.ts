/**
 * The solar sales cycle for one CRM lead: field labels, the steps from first call
 * to commissioning, and what to do next. Pure, unit-tested, no imports.
 * Storage and permissions: supabase/sql/19_solar_sales.sql.
 */

export const CALL_OUTCOME = {
  connected: 'Spoke to them', callback: 'Asked to call back', no_answer: 'No answer', switched_off: 'Switched off or busy', wrong_number: 'Wrong number',
} as const;
export const INTEREST = { hot: 'Very interested', warm: 'Somewhat interested', cold: 'Not sure yet', not_interested: 'Not interested' } as const;
export const TIMELINE = { now: 'As soon as possible', '3_months': 'Within 3 months', '6_months': 'Within 6 months', later: 'Later' } as const;
export const FINANCE = { own_funds: 'Own funds', loan: 'Bank loan', opex: 'Pay per unit (OPEX / PPA)', undecided: 'Not decided' } as const;
export const CONNECTION = { ht: 'HT (high tension)', lt: 'LT (low tension)' } as const;
export const ROOF_OWNER = { owned: 'Owned', rented: 'Rented or leased' } as const;
export const ROOF_TYPE = { concrete: 'Concrete', metal_sheet: 'Metal sheet', cement_sheet: 'Cement sheet', tiled: 'Tiled', ground: 'Ground', mixed: 'Mixed' } as const;

export const ENUM_FIELDS = { interest: INTEREST, timeline: TIMELINE, finance: FINANCE, connection: CONNECTION, roof_owner: ROOF_OWNER, roof_type: ROOF_TYPE } as const;
export const NUMBER_FIELDS = ['monthly_bill_inr', 'monthly_units', 'sanctioned_load_kva'] as const;
export const TEXT_FIELDS = ['decision_maker', 'competitor', 'eb_number'] as const;

/** Dated steps, in the order a commercial rooftop sale normally runs. */
export const SALE_STEPS = [
  ['bill_received_on', 'Electricity bill received'], ['site_visit_on', 'Site visit done'], ['proposal_sent_on', 'Proposal sent'],
] as const;
export const DELIVERY_STEPS = [
  ['agreement_on', 'Agreement signed'], ['advance_on', 'Advance received'], ['discom_applied_on', 'Applied to TNPDCL'], ['discom_approved_on', 'TNPDCL approval received'],
  ['installed_on', 'Installation finished'], ['inspected_on', 'Safety inspection passed'], ['meter_on', 'Solar meter fitted'], ['commissioned_on', 'Commissioned'], ['final_payment_on', 'Final payment received'],
] as const;
export const DATE_FIELDS = [...SALE_STEPS, ...DELIVERY_STEPS].map(([k]) => k);
export type DateField = (typeof SALE_STEPS)[number][0] | (typeof DELIVERY_STEPS)[number][0];

export type CrmSolar = { [K in keyof typeof ENUM_FIELDS]: string | null } & { [K in (typeof NUMBER_FIELDS)[number]]: number | null }
  & { [K in (typeof TEXT_FIELDS)[number]]: string | null } & { [K in DateField]: string | null };

/** Label for a stored code; unknown codes are shown as they are rather than hidden. */
export const labelOf = (map: Record<string, string>, code: string | null | undefined): string | null => (code ? map[code] ?? code : null);

/** PostgREST returns a one-to-one embed as an object but types it as an array. */
export const oneSolar = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

export type CallRow = { lead_id: string | null; outcome: string | null; occurred_at: string | null };
export type CallSummary = { count: number; lastOutcome: string | null; lastAt: string | null; spoke: boolean };
/** Calls per lead. Rows may come in any order. */
export function summarizeCalls(rows: CallRow[]): Map<string, CallSummary> {
  const out = new Map<string, CallSummary>();
  for (const r of rows) {
    if (!r.lead_id) continue;
    const s = out.get(r.lead_id) ?? { count: 0, lastOutcome: null, lastAt: null, spoke: false };
    s.count++;
    // Calls logged before results existed have no outcome; they were written up by hand, so somebody was spoken to.
    if (r.outcome === null || r.outcome === 'connected' || r.outcome === 'callback') s.spoke = true;
    if (!s.lastAt || (r.occurred_at ?? '') > s.lastAt) { s.lastAt = r.occurred_at; s.lastOutcome = r.outcome; }
    out.set(r.lead_id, s);
  }
  return out;
}

/** The one thing to do now. Follows the cycle: reach them, qualify, bill, visit, proposal, close, deliver. */
export function nextStep(x: { stage: string; calls?: CallSummary; solar: Partial<CrmSolar> | null; hasContact: boolean }): string {
  const s = x.solar ?? {}, c = x.calls;
  if (x.stage === 'lost') return 'This lead is lost. If they come back, an owner or admin can move it to Interested.';
  if (x.stage === 'won') {
    const step = DELIVERY_STEPS.find(([k]) => !s[k]);
    return step ? `Project won. Next: ${step[1].replace(/^[A-Z](?=[a-z])/, (a) => a.toLowerCase())}.` : 'Everything is done. Ask for a referral and offer a maintenance contract.';
  }
  if (s.interest === 'not_interested') return 'They said they are not interested. Mark the lead Lost with the reason, or set a follow-up for later.';
  if (x.stage === 'proposal' || x.stage === 'negotiation') return 'Follow up on the quote: answer questions, agree the price and get the agreement signed.';
  if (x.stage === 'new' && !c) return 'Make the first call and record how it went.';
  if (c?.lastOutcome === 'wrong_number' && !c.spoke) return 'That number was wrong. Try another number from the list.';
  if (x.stage === 'new' && !c?.spoke) return 'Nobody has been reached yet. Try again at another time, or use another number.';
  if (!s.interest) return 'Find out how interested they are, and who decides.';
  if (s.monthly_bill_inr == null && s.monthly_units == null && !s.bill_received_on) return 'Ask for the latest electricity bill: it gives the amount, the units and the sanctioned load.';
  if (!x.hasContact) return 'Change the status to Interested and add the person who decides as the contact.';
  if (!s.site_visit_on) return 'Book a site visit to check the roof, shadows and the electrical room.';
  if (!s.proposal_sent_on) return 'Prepare the quote and send it, then change the status to Quote sent.';
  return 'Change the status to Quote sent, then follow up until the agreement is signed.';
}

export type SizeHint = { kwp: number; limit: 'usage' | 'roof' | 'load'; units: number } | null;
/**
 * Rough system size from what they use, held to the roof and to the sanctioned load
 * (TNPDCL allows solar only up to the sanctioned load). Needs monthly units, or a bill
 * and a tariff; with neither there is no size, rather than a guessed one.
 */
export function sizeHint(x: { bill: number | null; units: number | null; tariff: number | null; loadKva: number | null; roofKwp: number | null; yieldKwh: number }): SizeHint {
  const units = x.units || (x.bill && x.tariff ? x.bill / x.tariff : null);
  if (!units || !(x.yieldKwh > 0)) return null;
  const options: [number, 'usage' | 'roof' | 'load'][] = [[(units * 12) / x.yieldKwh, 'usage']];
  if (x.roofKwp) options.push([x.roofKwp, 'roof']);
  if (x.loadKva) options.push([x.loadKva, 'load']);
  const [kwp, limit] = options.sort((a, b) => a[0] - b[0])[0];
  return { kwp: Math.round(kwp), limit, units: Math.round(units) };
}
