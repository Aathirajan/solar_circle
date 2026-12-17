import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Montserrat } from 'next/font/google';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import { getViewer } from '@/lib/viewer';
import Nav from '@/components/Nav';
import Toast from '@/components/Toast';
import { siteUrl } from '@/lib/site';
import './globals.css';

// Brand display face (brand kit: Montserrat 700/800). next/font self-hosts it at build time: no runtime font request.
const montserrat = Montserrat({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-montserrat', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  openGraph: { url: '/', siteName: 'SolarCircle', type: 'website' },
  title: 'SolarCircle · Verified rooftop solar leads for EPCs', description: 'Verified C&I rooftop solar leads by pincode for solar EPCs in Tamil Nadu.',
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: 'any' }], apple: '/apple-touch-icon.png' },
  manifest: '/site.webmanifest',
};
export const viewport: Viewport = { themeColor: '#0A3B2A' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const v = await getViewer();
  return (
    // Browser extensions (Grammarly, Scribe) add attributes to <html>/<body> before hydration.
    <html lang="en" className={montserrat.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <a className="skip-link" href="#content">Skip to content</a>
        <Nav signedIn={!!v.userId} label={v.orgName} isAdmin={v.isAdmin} />
        <div id="content">{children}</div>
        <Toast />
        <footer className="wrap foot" style={{ paddingBottom: 32 }}>
          <p><b>Data sources.</b> Udyam MSME registrations and MCA company master data (data.gov.in, Government of India); roof footprints from Google Open Buildings v3 (CC BY 4.0); industrial estates © OpenStreetMap contributors (ODbL); business listing checks via Google Maps Platform; roof area and yearly energy from the Google Solar API. Base map © OpenFreeMap, OpenMapTiles, OpenStreetMap contributors.</p>
          <p><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms of use</Link></p>
        </footer>
      </body>
    </html>
  );
}
