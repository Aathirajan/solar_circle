import { NextResponse, type NextRequest } from 'next/server';
import { getViewer, canSeePincode } from '@/lib/viewer';
import { pincodeLeads } from '@/lib/data';

const cell = (v: unknown) => { const s = v == null ? '' : String(v); const safe = /^[=+\-@]/.test(s) ? "'" + s : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

export async function GET(req: NextRequest) {
  const pin = req.nextUrl.searchParams.get('pincode') || '';
  const v = await getViewer();
  if (!/^\d{6}$/.test(pin) || !canSeePincode(v, pin)) return NextResponse.json({ error: 'not subscribed to this pincode' }, { status: 403 });
  const rows = await pincodeLeads(pin, 2000);
  const cols = ['lead_id', 'enterprise_name', 'address', 'activity', 'verified_grade', 'mca_status', 'mca_cin', 'paidup_lakh', 'industrial_estate',
    'roof_sqft', 'planning_kwp', 'kwh_ac_year_est', 'solar_imagery', 'satellite_grade', 'existing_solar', 'roof_lat', 'roof_lng', 'flags'] as const;
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell((r as Record<string, unknown>)[c])).join(','))].join('\n');
  return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="solarcircle_${pin}.csv"`, 'Cache-Control': 'no-store' } });
}
