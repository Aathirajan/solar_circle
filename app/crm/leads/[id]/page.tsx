import Link from 'next/link';
import { crmViewer } from '../../../../lib/workspace';
import { authClient } from '../../../../lib/supabase/server';
import { getOrgMembership } from '../../../../lib/authz';
import { isUuid } from '../../../../lib/authz-pure';
import {
  CRM_STAGES,
  CRM_STAGE_LABEL,
  allowedStageTargets,
  buyerStageAllowed,
  crmStageIndex,
  isCrmStage,
  stageFieldGate,
} from '../../../../lib/crm-stages';
import ActionForm from '@/components/ActionForm';
import { followupDoneForm, stageForm } from '../../form-actions';
import { crmName, facilityId, type OppEmbed } from '../../../../lib/crm-names';
import ContactPicker, { type ContactOption } from '../../_components/contacts/ContactPicker';
import CreateContactForm from '../../_components/contacts/CreateContactForm';
import AssignLeadForm from '../../_components/activity/AssignLeadForm';
import LogActivityForm from '../../_components/activity/LogActivityForm';
import { activityBody, activityLabel } from '../../_components/activity/ActivityTimeline';
import DealForm from '../../_components/deal/DealForm';
import LogCallForm from '../../_components/solar/LogCallForm';
import { SolarDetailsForm, StepsForm } from '../../_components/solar/SolarForms';
import CallNumbers from '../../_components/solar/CallNumbers';
import { CALL_OUTCOME, INTEREST, labelOf, nextStep, oneSolar, sizeHint, summarizeCalls, type CrmSolar } from '../../../../lib/crm-solar';
import { DEFAULT_YIELD } from '../../../../lib/proposal-pure';
import { savedBrandKit } from '../../../../lib/proposal';
import { lead as getFacility } from '../../../../lib/data';
import { canSeePincode } from '../../../../lib/viewer';
import ConvertToProjectButton from '../../_components/convert/ConvertToProjectButton';

export const dynamic = 'force-dynamic';

type Lead = {
  id: string;
  org_id: string;
  stage: string;
  owner_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  lost_reason: string | null;
  expected_value_inr: number | null;
  expected_close_on: string | null;
  opportunities: OppEmbed | null;
  crm_solar: CrmSolar | CrmSolar[] | null;
  created_at: string | null;
};

type Activity = {
  id: string;
  type: string;
  outcome: string | null;
  body: string;
  occurred_at: string | null;
  due_at: string | null;
  done_at: string | null;
  created_at: string | null;
};

/** S3: lead detail. Header from an authenticated read, timeline from
 * `crm_activities` via the authenticated client, stage moves through the
 * `setLeadStage` server action only. `won` is never offered (only via conversion);
 * `lost` requires a reason and owner/admin (mirrors action validation). */
export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const v = await crmViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Lead</h1>
        <p>
          <Link href="/login">Sign in</Link> to view this lead.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Lead</h1>
        <p className="note">Your CRM could not be opened just now. Reload the page; if it keeps happening, contact SolarCircle.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;
  const { id } = await params;
  if (!isUuid(id)) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">Lead not found in your CRM.</p>
      </main>
    );
  }

  const role = await getOrgMembership(userId, orgId);
  if (!role) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">You are not a member of this organization.</p>
      </main>
    );
  }
  const isManager = role === 'owner' || role === 'admin';

  const client = await authClient();
  const [{ data: leadData, error: leadErr }, { data: activityData, error: activityErr }, { data: contactData }] = await Promise.all([
    client
      .from('crm_leads')
      .select(
        'id, org_id, stage, owner_id, contact_id, opportunity_id, lost_reason, expected_value_inr, expected_close_on, created_at, opportunities!opportunity_id(facility_lead_id, snapshot), crm_solar(*)',
      )
      .eq('id', id)
      .eq('org_id', orgId)
      .is('archived_at', null)
      .maybeSingle(),
    client
      .from('crm_activities')
      .select('id, type, outcome, body, occurred_at, due_at, done_at, created_at')
      .eq('org_id', orgId)
      .eq('lead_id', id)
      .is('archived_at', null)
      .order('occurred_at', { ascending: false })
      .limit(100),
    client
      .from('contacts')
      .select('id, display_name, phone, email, company_name')
      .eq('org_id', orgId)
      .is('archived_at', null)
      .order('display_name')
      .limit(500),
  ]);

  if (leadErr) {
    console.error(`CRM lead read failed: ${leadErr.message}`);
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="err" role="alert">
          This lead could not be loaded. Reload the page to try again.
        </p>
      </main>
    );
  }
  const lead = leadData as unknown as Lead | null;
  if (!lead) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">Lead not found in your CRM.</p>
      </main>
    );
  }

  const activities = ((activityData || []) as Activity[]).filter((a) => a && typeof a.id === 'string');

  // Active project check feeds the S6 slot contract below (display only here).
  const { data: projectData } = await client
    .from('projects')
    .select('id')
    .eq('org_id', orgId)
    .eq('lead_id', lead.id)
    .is('archived_at', null)
    .limit(1);
  const contacts = (contactData || []) as ContactOption[];
  const facility = facilityId(lead.opportunities);
  const nextDue = activities
    .filter((a) => a.type === 'followup' && !a.done_at && a.due_at)
    .map((a) => a.due_at as string)
    .sort()[0];
  const solar = oneSolar(lead.crm_solar);
  const calls = summarizeCalls(activities.filter((a) => a.type === 'call').map((a) => ({ ...a, lead_id: lead.id }))).get(lead.id);
  const contact = contacts.find((c) => c.id === lead.contact_id);
  // Roof capacity is lead data: only for viewers with that pincode. The size hint also works without it.
  const [kit, roof] = await Promise.all([savedBrandKit(orgId).catch(() => null), facility != null ? getFacility(facility) : null]);
  const size = sizeHint({ bill: solar?.monthly_bill_inr ?? null, units: solar?.monthly_units ?? null, tariff: Number(kit?.tariff) || null,
    loadKva: solar?.sanctioned_load_kva ?? null, roofKwp: roof && canSeePincode(v, roof.pincode) ? Number(roof.planning_kwp) || null : null, yieldKwh: Number(kit?.yield_kwh) || DEFAULT_YIELD });
  const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  const hasActiveProject = !!projectData && projectData.length > 0;

  // Stage options mirror the action/RPC validation: `won` is never offered
  // (allowedStageTargets already excludes it; the explicit filter is a second
  // layer). Buyers see only forward moves on their assigned leads.
  const gateCtx = {
    contactId: lead.contact_id,
    expectedValueInr: lead.expected_value_inr,
    expectedCloseOn: lead.expected_close_on,
    ownerId: lead.owner_id,
  };
  const targets = allowedStageTargets(lead.stage)
    .filter((s) => s !== 'won')
    .filter((s) => (isManager ? true : buyerStageAllowed(lead.stage, s, lead.owner_id, userId)));
  const options = targets.map((s) => ({
    stage: s,
    // `lost` collects its reason from the form input, so it is never
    // disabled for a missing reason here; the action enforces it.
    gate: s === 'lost' ? null : stageFieldGate(s, gateCtx),
  }));
  // Offer the next step forward, not the first stage in the list: that one would move the lead back.
  const nextStage = (options.find((o) => !o.gate && crmStageIndex(o.stage) > crmStageIndex(lead.stage) && o.stage !== 'lost') ?? options.find((o) => !o.gate) ?? options[0])?.stage;
  const unmetGates = options.filter((o) => o.gate).map((o) => `${CRM_STAGE_LABEL[o.stage]}: ${o.gate}`);
  const canMove = isManager || lead.owner_id === userId;

  return (
    <main className="wrap band crm-page">
      <p className="crumb">
        <Link href="/crm/leads">← Leads</Link> · <Link href="/crm/pipeline">Pipeline</Link>
      </p>
      <div className="pagehead lead-head">
        <h1>{crmName(lead.opportunities, lead.id)}</h1>
        {facility != null && <div className="actions">
          <Link className="btn" href={`/leads/${facility}`}>Roof and company details</Link>
          <Link className="btn primary" href={`/leads/${facility}/proposal`}>Create proposal</Link>
        </div>}
      </div>
      {lead.stage === 'lost' ? <p><span className="badge warn">Lost</span></p> : <ol className="stagebar" aria-label="Stage">
        {CRM_STAGES.filter((s) => s !== 'lost').map((s) => {
          const at = crmStageIndex(lead.stage), i = crmStageIndex(s);
          return <li key={s} className={i < at ? 'done' : undefined} aria-current={i === at ? 'step' : undefined}>{CRM_STAGE_LABEL[s]}</li>;
        })}
      </ol>}
      <aside className="panel nextstep" aria-label="Next step"><p className="eyebrow">Next step</p><p style={{ margin: 0 }}>{nextStep({ stage: lead.stage, calls, solar, hasContact: !!lead.contact_id })}</p></aside>
      <div className="metrics">
        <div><b>{calls ? calls.count : 'Not called'}</b><span>{calls ? `call${calls.count === 1 ? '' : 's'}, last ${calls.lastAt ? day(calls.lastAt) : ''}: ${(labelOf(CALL_OUTCOME, calls.lastOutcome) ?? 'logged').toLowerCase()}` : 'no call recorded yet'}</span></div>
        <div><b>{labelOf(INTEREST, solar?.interest) ?? '–'}</b><span>interest</span></div>
        <div><b>{solar?.monthly_bill_inr != null ? `₹${Number(solar.monthly_bill_inr).toLocaleString('en-IN')}` : '–'}</b><span>electricity bill a month</span></div>
        <div><b>{nextDue ? day(nextDue) : '–'}</b><span>next follow-up</span></div>
      </div>

      <div className="lead-cols">
        <div className="lead-work">
        <section className="panel"><h2>Call them</h2>
          <div className="callbox"><CallNumbers viewer={v} facility={facility} contact={contact} />
          {canMove ? <div style={{ marginTop: 16 }}><LogCallForm orgId={orgId} leadId={lead.id} interest={solar?.interest ?? null} /></div>
            : <p className="note">This lead is assigned to someone else, so only they or an admin can record calls.</p>}
          </div>
        </section>
        <section className="panel"><h2>Electricity, site and decision</h2>
          {size && <p className="note"><b>About {size.kwp.toLocaleString('en-IN')} kWp</b> would suit them, limited by {size.limit === 'usage' ? 'what they use' : size.limit === 'roof' ? 'the roof' : 'the sanctioned load'} (about {size.units.toLocaleString('en-IN')} units a month). Estimate; confirm on site.</p>}
          {!size && solar?.monthly_bill_inr != null && <p className="note">Add the units, or set your tariff in the <Link href="/crm/brand">brand kit</Link>, to get a suggested system size.</p>}
          {canMove ? <SolarDetailsForm key={solar?.interest ?? 'none'} orgId={orgId} leadId={lead.id} solar={solar} /> : <p className="note">Only the person assigned or an admin can edit these details.</p>}
        </section>
      {canMove && <section className="panel"><h2>{lead.stage === 'won' ? 'Steps to commissioning' : 'Sales steps'}</h2><p className="note" style={{ marginTop: 0 }}>Enter the date each step was done.{lead.stage !== 'won' && ' Approval, installation and commissioning steps appear once the lead is won.'}</p>
          <StepsForm orgId={orgId} leadId={lead.id} solar={solar} won={lead.stage === 'won'} /></section>}

      {canMove && <section className="panel"><h2>Log a visit, message or note</h2><LogActivityForm orgId={orgId} leadId={lead.id} /></section>}

        <section>
      <h2>Timeline ({activities.length})</h2>
      {activityErr ? (
        <p className="err" role="alert">
          The timeline could not be loaded. Reload the page to try again.
        </p>
      ) : activities.length === 0 ? (
        <p className="note">No activity yet — calls, visits, notes and stage changes will appear here.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {activities.map((a) => (
            <li key={a.id} className="panel" style={{ padding: 12 }}>
              <span className="badge">{activityLabel(a.type)}{a.outcome ? `: ${(labelOf(CALL_OUTCOME, a.outcome) ?? '').toLowerCase()}` : ''}</span>
              <span className="note">
                {a.occurred_at ? new Date(a.occurred_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}
                {a.due_at ? ` · due ${new Date(a.due_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}` : ''}
              </span>
              <span className="strong">{activityBody(a.body)}</span>
              {a.type === 'followup' && (a.done_at ? <span className="note"> Done</span> : canMove && (
                <ActionForm action={followupDoneForm}><input type="hidden" name="org_id" value={orgId} /><input type="hidden" name="activity_id" value={a.id} />
                  <button className="btn small">Mark done</button></ActionForm>))}
            </li>
          ))}
        </ul>
      )}
        </section>
        </div>
        <aside className="panel lead-side" aria-label="Lead record">
          <section>
      <h2>Lead</h2>
      <dl className="kv">
        <dt>Owner</dt>
        <dd>{lead.owner_id === userId ? 'you' : lead.owner_id ? 'assigned' : 'unassigned'}</dd>
        <dt>Contact</dt>
        <dd>{lead.contact_id ? contact?.display_name ?? 'Linked' : 'None yet; needed before Qualified'}</dd>
        <dt>Expected value</dt>
        <dd>{lead.expected_value_inr != null ? `₹${Number(lead.expected_value_inr).toLocaleString('en-IN')}` : '—'}</dd>
        <dt>Expected close</dt>
        <dd>{lead.expected_close_on ? new Date(lead.expected_close_on).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '—'}</dd>
        {lead.stage === 'lost' && (
          <>
            <dt>Lost reason</dt>
            <dd>{lead.lost_reason ?? '—'}</dd>
          </>
        )}
      </dl>
          </section>
          <section>
      <h2>Move stage</h2>
      {!canMove ? (
        <p className="note">This lead is assigned to someone else, so only they or an admin can move it.</p>
      ) : options.length === 0 ? (
        <p className="note">
          No stage moves available{lead.stage === 'won' ? '. This lead is won.' : ' for your role on this lead.'}
        </p>
      ) : (
        <ActionForm action={stageForm} className="stack">
          <input type="hidden" name="org_id" value={orgId} />
          <input type="hidden" name="lead_id" value={lead.id} />
          <label>
            New stage
            <select name="stage" key={lead.stage} defaultValue={nextStage}>
              {options.map((o) => (
                <option key={o.stage} value={o.stage} disabled={o.gate !== null} title={o.gate ?? undefined}>
                  {CRM_STAGE_LABEL[o.stage]}
                  {o.gate ? ` — ${o.gate}` : ''}
                </option>
              ))}
            </select>
          </label>
          {options.some((o) => o.stage === 'lost') && (
            <label>
              Lost reason (required when setting lost)
              <input name="lost_reason" maxLength={2000} placeholder="Why was this lead lost?" />
            </label>
          )}
          {unmetGates.length > 0 && <p className="note">Still needed: {unmetGates.join('; ')}.</p>}
          <div>
            <button type="submit" className="btn primary">
              Move stage
            </button>
          </div>
        </ActionForm>
      )}
          </section>
          <section>
      <h2>Contact</h2>
      <ContactPicker orgId={orgId} leadId={lead.id} contacts={contacts} currentContactId={lead.contact_id} canLink={canMove} />
      {isManager && <details><summary>Add a new contact</summary><CreateContactForm orgId={orgId} canCreate /></details>}
          </section>
      {canMove && lead.stage !== 'won' && <section>
        <h2>Deal</h2>
        <p className="note">The Proposal stage needs both of these.</p>
        <DealForm orgId={orgId} leadId={lead.id} value={lead.expected_value_inr} closeOn={lead.expected_close_on} />
      </section>}
      {isManager && !v.personal && <section><h2>Owner</h2><AssignLeadForm orgId={orgId} leadId={lead.id} currentOwnerId={lead.owner_id} /></section>}
      {isManager && lead.stage !== 'won' && <section><h2>Win this lead</h2>
        {lead.stage === 'negotiation'
          ? <ConvertToProjectButton leadId={lead.id} orgId={orgId} hasActiveProject={hasActiveProject} />
          : <p className="note">Move the lead to Negotiation first; then you can mark it as won.</p>}</section>}
        </aside>
      </div>
    </main>
  );
}
