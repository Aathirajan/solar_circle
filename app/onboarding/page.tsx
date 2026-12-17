import Link from 'next/link';
import { redirect } from 'next/navigation';
import { loginHref } from '@/lib/next-path';
import { getViewer } from '@/lib/viewer';
import ActionForm from '@/components/ActionForm';
import { createMyOrg } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Set up your company · SolarCircle', robots: { index: false, follow: false } };

/** First-run workspace setup: one company profile, then straight to the account. */
export default async function Onboarding() {
  const v = await getViewer();
  if (!v.userId) redirect(loginHref('/onboarding'));
  if (v.isAdmin) redirect('/admin');
  if (v.orgId && !v.personal) redirect('/account');
  return (
    <main className="wrap band narrow">
      <p className="crumb"><Link href="/account">← Back</Link></p>
      <h1>Set up your company</h1>
      <p className="lede" style={{ margin: '8px 0 20px' }}>One profile is enough to get started. You can reserve territory and invite teammates right after.</p>
      <ActionForm action={createMyOrg} className="stack">
        <label htmlFor="name">Company name</label>
        <input id="name" name="name" required maxLength={200} autoComplete="organization" placeholder="Sunpeak Solar Pvt Ltd" />
        <label htmlFor="phone">Phone (optional)</label>
        <input id="phone" name="phone" inputMode="tel" autoComplete="tel" placeholder="+91 98400 12345" />
        <label htmlFor="gstin">GSTIN (optional)</label>
        <input id="gstin" name="gstin" maxLength={15} inputMode="text" placeholder="33ABCDE1234F1Z5" />
        <button className="btn primary" type="submit">Create workspace</button>
      </ActionForm>
      <p className="note">You become the workspace owner. Owners can invite teammates and manage seats.</p>
    </main>
  );
}
