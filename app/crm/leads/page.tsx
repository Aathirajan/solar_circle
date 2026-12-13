import Link from 'next/link';
import { crmViewer } from '../../../lib/workspace';
import { authClient } from '../../../lib/supabase/server';
import { CRM_STAGES, CRM_STAGE_LABEL, isCrmStage } from '../../../lib/crm-stages';
import { filterLeads } from '../pipeline/helpers';
import { crmName, type OppEmbed } from '../../../lib/crm-names';
import { CALL_OUTCOME, INTEREST, labelOf, oneSolar, summarizeCalls, type CallRow, type CallSummary } from '../../../lib/crm-solar';
import { bucketFollowup } from '../_components/activity/followups';

export const dynamic = 'force-dynamic';

type LeadRow = {
  id: string;
  stage: string;
  owner_id: string | null;
  contact_id: string | null;
  expected_value_inr: number | null;
  expected_close_on: string | null;
  created_at: string | null;
  contact_name: string;
  company: string;
  interest: string | null;
  bill: number | null;
  call?: CallSummary;
  due: string | null;
};

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** S3: filterable org lead list. Reads go through the authenticated client
 * (RLS-enforced); failures render as errors, never as an empty list.
 * Filtering reuses the pure `filterLeads` helper (unit-tested); the form is
 * a plain GET so filters stay bookmarkable. */
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; mine?: string; q?: string; calls?: string; interest?: string }>;
}) {
  const v = await crmViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Leads</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your leads.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Leads</h1>
        <p className="note">Your CRM could not be opened just now. Reload the page; if it keeps happening, contact SolarCircle.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;
  const sp = await searchParams;
  const stageParam = typeof sp.stage === 'string' && (sp.stage === 'all' || isCrmStage(sp.stage)) ? sp.stage : 'all';
  const mine = sp.mine === '1';
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 100) : '';

  const callsParam = sp.calls === 'none' || sp.calls === 'unreached' || sp.calls === 'due' ? sp.calls : '';
  const interestParam = typeof sp.interest === 'string' && Object.hasOwn(INTEREST, sp.interest) ? sp.interest : '';

  const client = await authClient();
  const [{ data, error }, { data: acts, error: actsErr }] = await Promise.all([client
    .from('crm_leads')
    .select('id, stage, owner_id, contact_id, expected_value_inr, expected_close_on, created_at, contacts(display_name), opportunities!opportunity_id(facility_lead_id, snapshot), crm_solar(interest, monthly_bill_inr)')
    .eq('org_id', orgId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(200),
  client.from('crm_activities').select('lead_id, type, outcome, occurred_at, due_at')
    .eq('org_id', orgId).is('archived_at', null).not('lead_id', 'is', null)
    .or('type.eq.call,and(type.eq.followup,done_at.is.null)')
    .order('occurred_at', { ascending: false }).limit(1000)]);

  if (error || actsErr) {
    console.error(`CRM leads read failed: ${(error || actsErr)?.message}`);
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/pipeline">← Pipeline</Link>
        </p>
        <h1>Leads</h1>
        <p className="err" role="alert">
          Your leads could not be loaded. Reload the page to try again.
        </p>
      </main>
    );
  }

  const activity = (acts || []) as (CallRow & { type: string; due_at: string | null })[];
  const callMap = summarizeCalls(activity.filter((a) => a.type === 'call'));
  const dueMap = new Map<string, string>();
  for (const a of activity) if (a.type === 'followup' && a.lead_id && a.due_at && a.due_at < (dueMap.get(a.lead_id) ?? '~')) dueMap.set(a.lead_id, a.due_at);

  const rows: LeadRow[] = ((data || []) as Array<{
    id: string;
    stage: string;
    owner_id: string | null;
    contact_id: string | null;
    expected_value_inr: number | null;
    expected_close_on: string | null;
    created_at: string | null;
    opportunities: OppEmbed | OppEmbed[] | null;
    contacts: { display_name: string | null } | { display_name: string | null }[] | null;
    crm_solar: { interest: string | null; monthly_bill_inr: number | null } | { interest: string | null; monthly_bill_inr: number | null }[] | null;
  }>)
    .filter((r) => r && typeof r.id === 'string')
    .map((r) => {
      const c = Array.isArray(r.contacts) ? r.contacts[0] : r.contacts;
      return { ...r, contacts: undefined as never, company: crmName(r.opportunities, r.id), contact_name: c?.display_name ?? '',
        interest: oneSolar(r.crm_solar)?.interest ?? null, bill: oneSolar(r.crm_solar)?.monthly_bill_inr ?? null, call: callMap.get(r.id), due: dueMap.get(r.id) ?? null } as LeadRow;
    });

  const visible = filterLeads(
    rows,
    { stage: stageParam, mine, q },
    userId,
    (row) => `${row.id} ${row.company} ${row.contact_name}`,
  ).filter((r) => (!interestParam || r.interest === interestParam)
    && (callsParam !== 'none' || !r.call) && (callsParam !== 'unreached' || (!!r.call && !r.call.spoke))
    && (callsParam !== 'due' || ['overdue', 'due-today'].includes(bucketFollowup(r.due))));

  return (
    <main className="wrap band crm-page">
      <p className="crumb">
        <Link href="/crm/pipeline">← Pipeline</Link>
      </p>
      <h1>Leads ({visible.length}{visible.length !== rows.length ? ` of ${rows.length}` : ''})</h1>
      <form method="get" className="filters" aria-label="Filter leads">
        <select name="stage" defaultValue={stageParam} aria-label="Stage">
          <option value="all">All stages</option>
          {CRM_STAGES.map((s) => (
            <option key={s} value={s}>
              {CRM_STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select name="calls" defaultValue={callsParam} aria-label="Calls">
          <option value="">All calls</option>
          <option value="none">Not called yet</option>
          <option value="unreached">Called, not reached</option>
          <option value="due">Follow-up due</option>
        </select>
        <select name="interest" defaultValue={interestParam} aria-label="Interest">
          <option value="">Any interest</option>
          {Object.entries(INTEREST).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <label className="note" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" name="mine" value="1" defaultChecked={mine} style={{ minHeight: 0 }} /> Assigned to me
        </label>
        <input name="q" defaultValue={q} placeholder="Search company or contact…" aria-label="Search" />
        <button type="submit" className="btn small">
          Filter
        </button>
      </form>
      {visible.length === 0 ? (
        <p className="note">
          {rows.length === 0
            ? 'No active leads yet. Press Start lead on a saved company in the CRM overview.'
            : 'No leads match these filters.'}
        </p>
      ) : (
        <div className="scroll">
          <table className="stack-t">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Stage</th>
                <th>Last call</th>
                <th>Interest</th>
                <th className="n">Bill a month</th>
                <th>Follow-up</th>
                <th className="n">Deal value</th>
                <th>Owner</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => (
                <tr key={l.id}>
                  <td data-l="Lead">
                    <Link href={`/crm/leads/${l.id}`}>{l.company}</Link>
                    {l.contact_name && <span className="sub">{l.contact_name}</span>}
                  </td>
                  <td data-l="Stage">
                    <span className="badge">{isCrmStage(l.stage) ? CRM_STAGE_LABEL[l.stage] : l.stage}</span>
                  </td>
                  <td data-l="Last call">{l.call ? <span>{labelOf(CALL_OUTCOME, l.call.lastOutcome) ?? 'Logged'}<span className="sub">{l.call.lastAt ? day(l.call.lastAt) : ''} · {l.call.count} call{l.call.count === 1 ? '' : 's'}</span></span> : <span className="note">Not called</span>}</td>
                  <td data-l="Interest">{labelOf(INTEREST, l.interest) ?? '—'}</td>
                  <td data-l="Bill a month" className="n">{l.bill != null ? `₹${Number(l.bill).toLocaleString('en-IN')}` : '—'}</td>
                  <td data-l="Follow-up">{l.due ? bucketFollowup(l.due) === 'overdue' ? <span className="badge warn">overdue · {day(l.due)}</span> : day(l.due) : '—'}</td>
                  <td data-l="Deal value" className="n">
                    {l.expected_value_inr != null ? `₹${Number(l.expected_value_inr).toLocaleString('en-IN')}` : '—'}
                  </td>
                  <td data-l="Owner">{l.owner_id === userId ? 'you' : l.owner_id ? 'assigned' : 'unassigned'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
