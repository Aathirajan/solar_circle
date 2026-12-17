import Link from 'next/link';
import { crmViewer } from '@/lib/workspace';
import { getOrgMembership } from '@/lib/authz';
import { savedBrandKit } from '@/lib/proposal';
import CrmPageHead from '../_components/ui/CrmPageHead';
import BrandForm from './BrandForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Brand kit · SolarCircle', robots: { index: false, follow: false } };

/** Our side of every proposal: logo, colours, contact details, standard rates. */
export default async function BrandPage() {
  const v = await crmViewer();
  if (!v.userId) return <main className="wrap band"><h1>Brand kit</h1><p><Link href="/login?next=%2Fcrm%2Fbrand">Sign in</Link> to set up your brand.</p></main>;
  const loaded = v.orgId
    ? await Promise.all([savedBrandKit(v.orgId), getOrgMembership(v.userId, v.orgId)]).catch((e) => { console.error(e); return null; })
    : null;
  if (!loaded) return <main className="wrap band"><h1>Brand kit</h1><p className="err" role="alert">Your brand kit could not be loaded. Reload the page to try again.</p></main>;
  const [kit, role] = loaded;
  const canEdit = role === 'owner' || role === 'admin';
  return (
    <main className="wrap band">
      <CrmPageHead title="Brand kit" description="How your side of every proposal looks: logo, colours, contact details and standard rates." />
      {!kit && v.isAdmin && <p className="callout">Proposals use the SolarCircle brand until you save something here.</p>}
      {!canEdit && <p className="note">Only owners and admins can change the brand kit.</p>}
      <BrandForm kit={kit} canEdit={canEdit} />
    </main>
  );
}
