import { NextResponse, type NextRequest } from 'next/server';
/**
 * CSV of every trial share matching the dashboard's filter and search (all
 * pages, not just the visible one). Platform admins only; the check runs
 * before any data is read. No tokens, trial URLs or internal ids are
 * exported, and every cell is escaped and formula-guarded.
 *
 * Relative imports on purpose: the Vitest config has no '@/' alias.
 */
import { audit, requirePlatformAdmin } from '../../../../lib/authz';
import { scanFollowups } from '../../../../lib/followups';
import { followupsCsv, parseFollowupParams } from '../../../../lib/followups-pure';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requirePlatformAdmin();
  } catch {
    return NextResponse.json({ error: 'admins only' }, { status: 403 });
  }
  const p = parseFollowupParams(Object.fromEntries(req.nextUrl.searchParams));
  const now = new Date();
  const res = await scanFollowups({ filter: p.filter, q: p.q }, now);
  if (res.status !== 'ok') return NextResponse.json({ error: 'Export failed. Try again.' }, { status: 500 });
  // The search text may be a phone number: log only the filter and row count.
  await audit('booth.followups.export', { detail: `filter=${p.filter} rows=${res.rows.length}` });
  const day = now.toISOString().slice(0, 10);
  return new NextResponse(followupsCsv(res.rows, now), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="solarcircle_expo_followups_${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
