import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { CRM_STAGES, CRM_STAGE_LABEL, crmStageIndex, isCrmStage, type CrmStage } from '@/lib/crm-stages';
import { CALL_OUTCOME, INTEREST, labelOf, nextStep, sizeHint, summarizeCalls } from '@/lib/crm-solar';
import type { Lead } from '@/lib/data';
import { inr } from '@/lib/format';
import { leadPhones } from '@/lib/lead-phones';
import { savedBrandKit } from '@/lib/proposal';
import { DEFAULT_YIELD } from '@/lib/proposal-pure';
import { canSeePincode, type Viewer } from '@/lib/viewer';
import { crmMe, orgContacts, savedOwner, teamNames, type LeadRecord } from '@/lib/work-leads';
import { canWork } from '@/lib/work-leads-pure';
import { followupDoneForm } from '../../form-actions';
import { activityBody, activityLabel } from '../activity/ActivityTimeline';
import AssignLeadForm from '../activity/AssignLeadForm';
import LogActivityForm from '../activity/LogActivityForm';
import { bucketFollowup } from '../activity/followups';
import ContactPicker from '../contacts/ContactPicker';
import DealForm from '../deal/DealForm';
import { SolarDetailsForm, StepsForm } from '../solar/SolarForms';
import LeadActions from './LeadActions';

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

function Due({ at }: { at: string }) {
  const b = bucketFollowup(at);
  if (b === 'overdue') return <span className="badge warn">Follow-up was due {day(at)}</span>;
  return b === 'due-today' ? <span className="badge prime">Follow-up today</span> : <span className="badge">Follow up on {day(at)}</span>;
}

/**
 * Everything for working one lead: call, status, what to do next, history and sale details.
 * `record` is null until the first call or status change. `facility` is our own data about the
 * company: it is used only when the viewer holds its pincode.
 */
export default async function LeadWorkspace({ v, facility, record: r, name }: { v: Viewer; facility: Lead | null; record: LeadRecord | null; name: string }) {
  const orgId = v.orgId, userId = v.userId!;
  const shown = facility && canSeePincode(v, facility.pincode) ? facility : null;
  const [me, phones, team, contacts, kit, saver] = await Promise.all([
    crmMe(userId, orgId),
    leadPhones(shown, r?.contact ? { name: r.contact.display_name, phone: r.contact.phone } : null),
    teamNames(orgId, v.personal),
    r && orgId ? orgContacts(orgId) : [],
    orgId ? savedBrandKit(orgId).catch(() => null) : null,
    !r && orgId && shown ? savedOwner(orgId, shown.lead_id) : undefined,
  ]);
  const stage: CrmStage = r && isCrmStage(r.stage) ? r.stage : 'new';
  const ownerId = r ? r.owner_id : saver;
  const calls = r ? summarizeCalls(r.activities.filter((a) => a.type === 'call').map((a) => ({ ...a, lead_id: r.id }))).get(r.id) : undefined;
  const due = (r?.activities ?? []).filter((a) => a.type === 'followup' && !a.done_at && a.due_at).map((a) => a.due_at!).sort()[0] ?? null;
  const solar = r?.solar ?? null;
  const lead = { leadId: r?.id ?? null, facilityId: r?.facilityId ?? shown?.lead_id ?? null, name, stage, ownerId, hasContact: !!r?.contact_id,
    hasDeal: r?.expected_value_inr != null && !!r.expected_close_on, interest: solar?.interest ?? null, due };
  const mayWork = canWork(lead, me);
  const size = sizeHint({ bill: solar?.monthly_bill_inr ?? null, units: solar?.monthly_units ?? null, tariff: Number(kit?.tariff) || null, loadKva: solar?.sanctioned_load_kva ?? null,
    roofKwp: Number(shown?.planning_kwp) || null, yieldKwh: Number(kit?.yield_kwh) || DEFAULT_YIELD });
  const facts = [
    calls && `${calls.count} call${calls.count === 1 ? '' : 's'}${calls.lastAt ? `, last ${day(calls.lastAt)}` : ''}: ${(labelOf(CALL_OUTCOME, calls.lastOutcome) ?? 'logged').toLowerCase()}`,
    labelOf(INTEREST, solar?.interest),
    r?.contact && `Contact: ${r.contact.display_name}`,
    r?.expected_value_inr != null && `${inr(r.expected_value_inr)}${r.expected_close_on ? `, expected by ${day(r.expected_close_on)}` : ''}`,
    solar?.monthly_bill_inr != null && `Bill ${inr(solar.monthly_bill_inr)} a month`,
    ownerId && ownerId !== userId && `With ${team[ownerId] ?? 'a teammate'}`,
    r?.lost_reason && stage === 'lost' && `Lost: ${r.lost_reason}`,
  ].filter(Boolean) as string[];

  return (
    <section className="workspace" aria-label="Calls and status">
      {stage !== 'lost' && <ol className="stagebar" aria-label="Status">
        {CRM_STAGES.filter((s) => s !== 'lost').map((s) => {
          const at = crmStageIndex(stage), i = crmStageIndex(s);
          return <li key={s} className={i < at ? 'done' : undefined} aria-current={i === at ? 'step' : undefined}>{CRM_STAGE_LABEL[s]}</li>;
        })}
      </ol>}
      <div className="work-cols">
        <div className="panel work-call">
          <h2>Call and status</h2>
          <LeadActions page lead={lead} phones={phones} me={me} />
          {!mayWork && <p className="note">{team[ownerId ?? ''] ?? 'A teammate'} is working on this lead. Ask them or an admin to change it.</p>}
        </div>
        <div className="panel work-next">
          <h2>Next step</h2>
          {due && stage !== 'lost' && <p><Due at={due} /></p>}
          <p>{nextStep({ stage, calls, solar, hasContact: !!r?.contact_id })}</p>
          {facts.length > 0 && <ul className="work-facts">{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
          {size && <p className="note"><b>About {size.kwp.toLocaleString('en-IN')} kWp</b> would suit them, limited by {size.limit === 'usage' ? 'what they use' : size.limit === 'roof' ? 'the roof' : 'the sanctioned load'}. Estimate; confirm on site.</p>}
          {shown && <p><Link className="btn" href={`/leads/${shown.lead_id}/proposal`}>Create proposal</Link></p>}
        </div>
      </div>

      {r && orgId && <>
        <div className="panel">
          <h2>History</h2>
          <ul className="history">
            {r.activities.map((a) => (
              <li key={a.id}>
                <div><b>{activityLabel(a.type)}{a.outcome ? `: ${(labelOf(CALL_OUTCOME, a.outcome) ?? '').toLowerCase()}` : ''}</b>
                  {a.body && <p>{activityBody(a.body)}{a.type === 'followup' && a.due_at ? `, ${day(a.due_at)}` : ''}</p>}
                  {a.occurred_at && <span className="note">{new Date(a.occurred_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>}</div>
                {a.type === 'followup' && (a.done_at ? <span className="badge">Done</span> : mayWork && (
                  <ActionForm action={followupDoneForm}><input type="hidden" name="org_id" value={orgId} /><input type="hidden" name="activity_id" value={a.id} />
                    <button className="btn small">Mark done</button></ActionForm>))}
              </li>))}
          </ul>
        </div>
        {mayWork && <div className="work-more">
          <details className="panel"><summary>Add a visit, message or note</summary><LogActivityForm orgId={orgId} leadId={r.id} /></details>
          <details className="panel"><summary>Electricity bill, site and decision</summary>
            {!size && solar?.monthly_bill_inr != null && <p className="note">Add the units, or set your tariff in the <Link href="/crm/brand">brand kit</Link>, to get a suggested system size.</p>}
            <SolarDetailsForm key={solar?.interest ?? 'none'} orgId={orgId} leadId={r.id} solar={solar} /></details>
          <details className="panel" open={stage === 'won'}><summary>{stage === 'won' ? 'Steps to commissioning' : 'Sales steps and dates'}</summary>
            <p className="note">Enter the date each step was done.</p>
            <StepsForm orgId={orgId} leadId={r.id} solar={solar} won={stage === 'won'} /></details>
          <details className="panel"><summary>Contact and deal value</summary>
            <ContactPicker orgId={orgId} leadId={r.id} contacts={contacts} currentContactId={r.contact_id} canLink />
            {stage !== 'won' && <DealForm orgId={orgId} leadId={r.id} value={r.expected_value_inr} closeOn={r.expected_close_on} />}</details>
          {me.manager && !v.personal && <details className="panel"><summary>Who works on this lead</summary><AssignLeadForm orgId={orgId} leadId={r.id} currentOwnerId={r.owner_id} /></details>}
        </div>}
      </>}
    </section>
  );
}
