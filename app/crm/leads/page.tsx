import Link from 'next/link';
import { getViewer } from '../../../lib/viewer';
import { authClient } from '../../../lib/supabase/server';
import { CRM_STAGES, CRM_STAGE_LABEL, isCrmStage } from '../../../lib/crm-stages';
import { filterLeads } from '../pipeline/helpers';

export const dynamic = 'force-dynamic';

type LeadRow = {
  id: string;
  stage: string;
  owner_id: string | null;
  contact_id: string | null;
  expected_value_inr: number | null;
  expected_close_on: string | null;
  created_at: string | null;
  contact_name: string;
};

/** S3: filterable org lead list. Reads go through the authenticated client
 * (RLS-enforced); failures render as errors, never as an empty list.
 * Filtering reuses the pure `filterLeads` helper (unit-tested); the form is
 * a plain GET so filters stay bookmarkable. */
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; mine?: string; q?: string }>;
}) {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Leads</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization leads.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Leads</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;
  const sp = await searchParams;
  const stageParam = typeof sp.stage === 'string' && (sp.stage === 'all' || isCrmStage(sp.stage)) ? sp.stage : 'all';
  const mine = sp.mine === '1';
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 100) : '';

  const client = await authClient();
  const { data, error } = await client
    .from('crm_leads')
    .select('id, stage, owner_id, contact_id, expected_value_inr, expected_close_on, created_at, contacts(display_name)')
    .eq('org_id', orgId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/pipeline">← Pipeline</Link>
        </p>
        <h1>Leads</h1>
        <p className="err" role="alert">
          Leads are unavailable: {error.message} — the CRM tables or migrations may not be applied yet.
          No data is shown rather than a partial list.
        </p>
      </main>
    );
  }

  const rows: LeadRow[] = ((data || []) as Array<{
    id: string;
    stage: string;
    owner_id: string | null;
    contact_id: string | null;
    expected_value_inr: number | null;
    expected_close_on: string | null;
    created_at: string | null;
    contacts: { display_name: string | null } | { display_name: string | null }[] | null;
  }>)
    .filter((r) => r && typeof r.id === 'string')
    .map((r) => {
      const c = Array.isArray(r.contacts) ? r.contacts[0] : r.contacts;
      return { ...r, contacts: undefined as never, contact_name: c?.display_name ?? '' } as LeadRow;
    });

  const visible = filterLeads(
    rows,
    { stage: stageParam, mine, q },
    userId,
    (row) => `${row.id} ${row.contact_name}`,
  );

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm/pipeline">← Pipeline</Link>
      </p>
      <h1>Leads ({visible.length}{visible.length !== rows.length ? ` of ${rows.length}` : ''})</h1>
      <form method="get" className="filters" aria-label="Filter leads">
        <select name="stage" defaultValue={stageParam} aria-label="Stage">
          <option value="all">All stages</option>
          {CRM_STAGES.map((s) => (
            <option key={s} value={s}>
              {CRM_STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <label className="note" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" name="mine" value="1" defaultChecked={mine} style={{ minHeight: 0 }} /> Assigned to me
        </label>
        <input name="q" defaultValue={q} placeholder="Search id or contact…" aria-label="Search" />
        <button type="submit" className="btn small">
          Filter
        </button>
      </form>
      {visible.length === 0 ? (
        <p className="note">
          {rows.length === 0
            ? 'No active leads yet. Convert an opportunity to start the pipeline.'
            : 'No leads match these filters.'}
        </p>
      ) : (
        <div className="scroll">
          <table className="stack-t">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Stage</th>
                <th>Owner</th>
                <th>Expected value</th>
                <th>Close on</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => (
                <tr key={l.id}>
                  <td data-l="Lead">
                    <Link href={`/crm/leads/${l.id}`}>Lead {l.id.slice(0, 8)}…</Link>
                    {l.contact_name && <span className="sub">{l.contact_name}</span>}
                  </td>
                  <td data-l="Stage">
                    <span className="badge">{isCrmStage(l.stage) ? CRM_STAGE_LABEL[l.stage] : l.stage}</span>
                  </td>
                  <td data-l="Owner">{l.owner_id === userId ? 'you' : l.owner_id ? 'assigned' : 'unassigned'}</td>
                  <td data-l="Expected value" className="n">
                    {l.expected_value_inr != null ? `₹${Number(l.expected_value_inr).toLocaleString('en-IN')}` : '—'}
                  </td>
                  <td data-l="Close on">{l.expected_close_on ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
