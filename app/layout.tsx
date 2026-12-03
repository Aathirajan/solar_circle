import type { Metadata } from 'next';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/800.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import { getViewer } from '@/lib/viewer';
import Nav from '@/components/Nav';
import './globals.css';

export const metadata: Metadata = { title: 'SolarCircle · Tamil Nadu rooftop solar territories', description: 'Verified C&I rooftop solar leads by pincode for EPCs in Tamil Nadu.' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const v = await getViewer();
  return (
    <html lang="en">
      <body>
        <Nav signedIn={!!v.userId} label={v.orgName} isAdmin={v.isAdmin} />
        {children}
        <footer className="wrap band foot">
          <p>Sources: Udyam MSME registrations and MCA company master data (data.gov.in, Government of India); roof footprints from Google Open Buildings v3 (CC BY 4.0); industrial estates © OpenStreetMap contributors (ODbL); business listing checks via Google Maps Platform; roof area and yearly energy from the Google Solar API. Base map © OpenFreeMap, OpenMapTiles, OpenStreetMap contributors.</p>
        </footer>
      </body>
    </html>
  );
}
