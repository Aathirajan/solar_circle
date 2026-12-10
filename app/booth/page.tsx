import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { siteUrlWarning } from '@/lib/booth-pure';
import BoothClient from './BoothClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Expo booth · SolarCircle', robots: { index: false, follow: false } };

/** Founder booth. Page-level gate mirrors /admin; every action re-checks requirePlatformAdmin(). */
export default async function Booth() {
  const v = await getViewer();
  if (!v.isAdmin) redirect(v.userId ? '/account' : '/login');
  const warning = siteUrlWarning(process.env.NEXT_PUBLIC_SITE_URL);
  return (
    <main className="wrap band mid booth">
      <header className="pagehead">
        <div>
          <p className="eyebrow">Global Solar Expo · founder booth</p>
          <h1>Expo booth</h1>
          <p className="lede">Enter an EPC&apos;s working pincode, check the three leads, then send them a 7-day trial link on WhatsApp.</p>
        </div>
        <div className="actions"><Link className="btn" href="/booth/followups">Follow-ups →</Link></div>
      </header>
      {warning && <p className="err" role="alert">{warning}</p>}
      <BoothClient />
    </main>
  );
}
