import { NextResponse, type NextRequest } from 'next/server';
import { getViewer } from '@/lib/viewer';
import { pincodeLeads } from '@/lib/data';
import { db } from '@/lib/supabase/admin';
import { audit } from '@/lib/authz';
import {
  clampExportRows,
  exportAuthDecision,
  exportMaxRowsFromEnv,
  exportQuotaDecision,
  exportQuotaFromEnv,
} from '@/lib/export-policy';

const cell = (v: unknown) => { const s = v == null ? '' : String(v); const safe = /^[=+\-@]/.test(s) ? "'" + s : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

// Per-user daily quota key namespace inside the existing rate_limits table
// (PK (ip, day)). Keyed by user id, never by spoofable request headers.
const quotaKey = (userId: string) => `export:${userId}`;
const today = () => new Date().toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  try {
    const pin = req.nextUrl.searchParams.get('pincode') || '';
    const v = await getViewer();
    if (exportAuthDecision({ signedIn: !!v.userId, isAdmin: v.isAdmin, pincodes: [...v.pincodes] }, pin) !== 'ok') {
      return NextResponse.json({ error: 'not subscribed to this pincode' }, { status: 403 });
    }

    const quota = exportQuotaFromEnv();
    const maxRows = exportMaxRowsFromEnv();
    const key = quotaKey(v.userId as string);
    const day = today();
    const { data: seen } = await db().from('rate_limits').select('count').eq('ip', key).eq('day', day).maybeSingle();
    const used = (seen as { count: number } | null)?.count || 0;
    if (exportQuotaDecision(used, quota) === 'exceeded') {
      await audit('export.quota_exceeded', { orgId: v.orgId, target: pin, detail: `used=${used} quota=${quota}` });
      return NextResponse.json({ error: 'Daily export quota exceeded. Contact us if you need more.' }, { status: 429 });
    }
    await db().from('rate_limits').upsert({ ip: key, day, count: used + 1 }, { onConflict: 'ip,day' });

    const rows = await pincodeLeads(pin, clampExportRows(undefined, maxRows));
    const cols = ['lead_id', 'enterprise_name', 'address', 'activity', 'verified_grade', 'mca_status', 'mca_cin', 'paidup_lakh', 'industrial_estate',
      'roof_sqft', 'planning_kwp', 'kwh_ac_year_est', 'solar_imagery', 'satellite_grade', 'existing_solar', 'roof_lat', 'roof_lng', 'flags'] as const;
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell((r as Record<string, unknown>)[c])).join(','))].join('\n');
    await audit('export.csv', { orgId: v.orgId, target: pin, detail: `rows=${rows.length}` });
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="solarcircle_${pin}.csv"`, 'Cache-Control': 'no-store' } });
  } catch (e) {
    // Never leak database internals to the downloader; the message stays generic.
    console.error(`export failed: ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: 'Export failed. Try again.' }, { status: 500 });
  }
}
