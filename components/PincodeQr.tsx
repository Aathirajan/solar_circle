'use client';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { publicSiteUrl } from '@/lib/booth-pure';

/** QR that opens a pincode's public page on a visitor's phone. Plain SVG, no canvas, no network. */
export default function PincodeQr({ pincode }: { pincode: string }) {
  const site = publicSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  const url = site ? `${site}/p/${pincode}` : null;
  const cells = useMemo(() => {
    if (!url) return null;
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [url]);
  if (!url || !cells) return <p className="note">Set NEXT_PUBLIC_SITE_URL to show a QR code for this pincode.</p>;
  return (
    <div className="boothqr">
      <svg viewBox={`0 0 ${cells.n} ${cells.n}`} role="img" aria-label={`QR code opening ${url}`} shapeRendering="crispEdges"><path d={cells.d} fill="#0A3B2A" /></svg>
      <div><p><b>Scan to open {pincode} on your phone</b></p><p className="note">{url.replace(/^https?:\/\//, '')}</p></div>
    </div>
  );
}
