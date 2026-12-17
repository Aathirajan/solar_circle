import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { lead as getLead, roofFootprint, apolloContacts } from '@/lib/data';
import { SQFT_PER_M2 } from '@/lib/footprint-geo';
import { loginHref } from '@/lib/next-path';
import { canSeePincode } from '@/lib/viewer';
import { crmViewer } from '@/lib/workspace';
import { ourBrand, savedBrandKit, savedProposal } from '@/lib/proposal';
import { startingKwp, type Proposal } from '@/lib/proposal-pure';
import StatusPage from '@/components/StatusPage';
import Brochure from './Brochure';
import ProposalForm from './ProposalForm';
import PrintButton from './PrintButton';
import './brochure.css';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };
const leadId = async (params: Params['params']) => {
  const id = Number((await params).id);
  return Number.isSafeInteger(id) && id >= 0 ? id : null;
};

/** The title becomes the PDF's file name, so it names the client, but only for someone who may see the lead. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const id = await leadId(params);
  const [l, v] = await Promise.all([id === null ? null : getLead(id), crmViewer()]);
  const name = l && canSeePincode(v, l.pincode) ? l.enterprise_name : null;
  return { title: name ? `Solar proposal for ${name}` : 'Solar proposal', robots: { index: false, follow: false } };
}

/** Co-branded proposal for one lead. It is complete as soon as it opens; the form refines and saves it. */
export default async function ProposalPage({ params }: Params) {
  const id = await leadId(params);
  if (id === null) notFound();
  const [l, v] = await Promise.all([getLead(id), crmViewer()]);
  if (!l || !canSeePincode(v, l.pincode)) {
    // Same answer for a lead that does not exist: a visitor cannot probe which ids are real or where they are.
    if (v.isAdmin) notFound();
    return (
    <StatusPage code="Locked · subscribers only" title="This lead is locked" body="Proposals can be made for leads in territories your account has a seat on."
      actions={v.userId ? [{ href: '/#territories', label: 'See territories', primary: true }] : [{ href: loginHref(`/leads/${id}/proposal`), label: 'Sign in', primary: true }]} />);
  }

  const loaded = v.orgId
    ? await Promise.all([savedBrandKit(v.orgId), savedProposal(v.orgId, id)]).catch((e) => { console.error(e); return null; })
    : null;
  if (!loaded) return (
    <main className="wrap band"><p className="crumb"><Link href={`/leads/${id}`}>← Back to the lead</Link></p><h1>Proposal</h1>
      <p className="err" role="alert">Proposals could not be loaded. Reload the page to try again.</p></main>);
  const [kit, saved] = loaded;
  const [fp, apollo] = await Promise.all([l.roof_id != null ? roofFootprint(l.roof_id) : null, saved ? null : apolloContacts(id)]);

  const p: Proposal = saved ?? {
    client_name: l.enterprise_name, contact_name: null,
    client_website: apollo?.company?.match === 'found' ? apollo.company.website : null,
    client_logo: null, client_color: null, kwp: startingKwp(l), price_per_kwp: kit?.price_per_kwp ?? null, tariff: kit?.tariff ?? null,
    yield_kwh: kit?.yield_kwh ?? null, valid_until: null, note: null,
  };
  const us = ourBrand(v, kit);
  const roofSqft = fp?.area_m2 ? Math.round(fp.area_m2 * SQFT_PER_M2) : l.roof_sqft;
  const missing = [!p.kwp && 'a system size', !p.price_per_kwp && 'a price per kWp', !p.tariff && 'their tariff'].filter(Boolean);

  return (
    <main className="wrap band">
      <div className="no-print">
        <p className="crumb"><Link href={`/leads/${id}`}>← Back to the lead</Link> · <Link href="/crm">CRM</Link></p>
        <div className="pagehead">
          <div><h1>Proposal for {p.client_name || 'this lead'}</h1>
            <p className="lede">In the print window, choose Save as PDF as the printer.</p></div>
          <div className="actions"><Link className="btn" href="/crm/brand">Edit our brand</Link><PrintButton /></div>
        </div>
        {us.company_name === 'Your company' && <p className="callout">The brochure does not have your company on it yet. <Link href="/crm/brand">Add your name and logo</Link> before you send it.</p>}
        {(l.satellite_grade === 'Already solar' || l.satellite_grade === 'Not a target') && <p className="callout">Satellite review marked this roof as “{l.satellite_grade.toLowerCase()}”. Check it before you send a proposal.</p>}
        {us.company_name !== 'Your company' && !us.phone && !us.email && <p className="callout">The brochure has no phone or email for you yet. <Link href="/crm/brand">Add them to the brand kit</Link>.</p>}
        {missing.length > 0 && <p className="callout">Add {missing.join(', ')} to show the full cost and savings.</p>}
        <details className="panel" open={!saved} style={{ marginBottom: 24 }}>
          <summary><b>Edit this proposal</b></summary>
          <ProposalForm leadId={id} p={p} />
        </details>
      </div>
      <Brochure us={us} p={p} date={saved?.updated_at ?? new Date().toISOString()}
        lead={{ address: l.address, activity: l.activity, roofSqft, geo: fp?.geo ?? null, shared: (l.roof_shared_by || 0) > 1 }} />
    </main>
  );
}
