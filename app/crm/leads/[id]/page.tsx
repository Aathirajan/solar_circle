import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isUuid } from '@/lib/authz-pure';
import { lead as getFacility } from '@/lib/data';
import { canSeePincode } from '@/lib/viewer';
import { loadRecord, type LeadRecord } from '@/lib/work-leads';
import { crmViewer } from '@/lib/workspace';
import { CrmFailed, CrmSignIn } from '../../_components/ui/CrmGate';
import LeadWorkspace from '../../_components/work/LeadWorkspace';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Lead · SolarCircle', robots: { index: false } };

/** A CRM lead by its own id. The full page is /leads/[facility]; this one remains for leads whose pincode seat has ended. */
export default async function CrmLeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await crmViewer();
  if (!v.userId) return <CrmSignIn title="Lead" next={isUuid(id) ? `/crm/leads/${id}` : '/crm/leads'} />;
  if (!v.orgId) return <CrmFailed title="Lead" />;
  let record: LeadRecord | null = null;
  if (isUuid(id)) {
    try { record = await loadRecord(v.orgId, { leadId: id }); } catch (e) {
      console.error(`Lead could not load: ${e instanceof Error ? e.message : e}`);
      return <CrmFailed title="Lead" />;
    }
  }
  if (!record) return <main className="wrap band"><h1>Lead not found</h1><p className="lede">It is not in your CRM.</p><p><Link className="btn primary" href="/crm/leads">All leads</Link></p></main>;
  const facility = record.facilityId != null ? await getFacility(record.facilityId) : null;
  if (facility && canSeePincode(v, facility.pincode)) redirect(`/leads/${facility.lead_id}`);
  return (
    <main className="wrap band crm-page has-workbar">
      <p className="crumb"><Link href="/crm/leads">Leads</Link></p>
      <h1>{record.name}</h1>
      {record.pincode && <p className="callout" role="note">You do not have a seat on {record.pincode} now, so our phone numbers and roof details are hidden. Your own notes and contacts stay. <Link href={`/pay/${record.pincode}`}>Get {record.pincode} back</Link></p>}
      <LeadWorkspace v={v} facility={null} record={record} name={record.name} />
    </main>
  );
}
