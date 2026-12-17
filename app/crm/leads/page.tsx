import Link from 'next/link';
import { CRM_STAGES, CRM_STAGE_LABEL, isCrmStage } from '@/lib/crm-stages';
import { INTEREST } from '@/lib/crm-solar';
import { crmMe, loadWork, phonesFor, teamNames } from '@/lib/work-leads';
import { filterWork, pageOf, sortWork, type LeadFilter } from '@/lib/work-leads-pure';
import { crmViewer } from '@/lib/workspace';
import { CrmFailed, CrmSignIn } from '../_components/ui/CrmGate';
import LeadList from '../_components/work/LeadList';
import FilterForm from './FilterForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Leads · SolarCircle', robots: { index: false } };

const CALLS = { none: 'Not called yet', unreached: 'Called, not reached', due: 'Follow-up due' } as const;
type Params = { stage?: string; mine?: string; q?: string; calls?: string; interest?: string; pincode?: string; page?: string };
const one = (x: unknown) => (typeof x === 'string' ? x : '');

async function load(v: Awaited<ReturnType<typeof crmViewer>>, f: LeadFilter, rawPage: string) {
  const [leads, me, team] = await Promise.all([loadWork(v), crmMe(v.userId!, v.orgId), teamNames(v.orgId, v.personal)]);
  const anyStage = filterWork(leads, { ...f, stage: '' }, me);
  const rows = sortWork(f.stage ? anyStage.filter((l) => l.stage === f.stage) : anyStage);
  const page = pageOf(rows, rawPage);
  return { leads, me, team, anyStage, found: rows.length, page, phones: await phonesFor(v, page.rows) };
}

/** Every lead in the pincodes this person holds, and everything already in their CRM. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const v = await crmViewer();
  if (!v.userId) return <CrmSignIn title="Leads" next="/crm/leads" />;
  if (!v.orgId) return <CrmFailed title="Leads" />;
  const sp = await searchParams;
  const f = {
    stage: isCrmStage(one(sp.stage)) ? one(sp.stage) : '', q: one(sp.q).slice(0, 100), pincode: /^\d{6}$/.test(one(sp.pincode)) ? one(sp.pincode) : '',
    calls: Object.hasOwn(CALLS, one(sp.calls)) ? one(sp.calls) : '', interest: Object.hasOwn(INTEREST, one(sp.interest)) ? one(sp.interest) : '', mine: sp.mine === '1',
  };
  const d = await load(v, f, one(sp.page)).catch((e: unknown) => { console.error(`Leads could not load: ${e instanceof Error ? e.message : e}`); return null; });
  if (!d) return <CrmFailed title="Leads" />;
  const { leads, page, found } = d;
  const link = (o: Partial<Record<keyof Params, string>>) => {
    const p = new URLSearchParams(Object.entries({ ...f, mine: f.mine ? '1' : '', ...o }).filter(([, x]) => x !== ''));
    return `/crm/leads${p.size ? `?${p}` : ''}`;
  };
  const count = (s: string) => (s ? d.anyStage.filter((l) => l.stage === s).length : d.anyStage.length).toLocaleString('en-IN');
  const pins = [...new Set(leads.map((l) => l.pincode).filter((p): p is string => !!p))].sort();
  const filtered = !!(f.q || f.pincode || f.calls || f.interest || f.mine || f.stage);
  return (
    <main className="wrap band crm-page">
      <h1>Leads</h1>
      <nav className="chips status-chips" aria-label="Status">
        {(['', ...CRM_STAGES] as const).map((s) => <Link key={s || 'all'} className="chip" aria-current={f.stage === s ? 'true' : undefined} href={link({ stage: s })}>{s ? CRM_STAGE_LABEL[s] : 'All'} <span className="num">{count(s)}</span></Link>)}
      </nav>
      <FilterForm>
        {f.stage && <input type="hidden" name="stage" value={f.stage} />}
        <input type="search" name="q" defaultValue={f.q} placeholder="Company, contact or phone" aria-label="Search leads" />
        {pins.length > 1 && <select name="pincode" defaultValue={f.pincode} aria-label="Pincode"><option value="">All pincodes</option>{pins.map((p) => <option key={p}>{p}</option>)}</select>}
        <select name="calls" defaultValue={f.calls} aria-label="Calls"><option value="">Any calls</option>{Object.entries(CALLS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select name="interest" defaultValue={f.interest} aria-label="Interest"><option value="">Any interest</option>{Object.entries(INTEREST).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        {Object.keys(d.team).length > 1 && <label className="choice"><input type="checkbox" name="mine" value="1" defaultChecked={f.mine} />Mine only</label>}
        <button className="btn">Search</button>
      </FilterForm>
      {found === 0 ? <div className="panel"><p>{filtered ? 'No leads match these filters.' : 'No leads yet. They appear here once you have a pincode.'}</p>
        <p>{filtered ? <Link className="btn" href="/crm/leads">Clear filters</Link> : <a className="btn primary" href="/#territories">Choose a pincode</a>}</p></div>
        : <LeadList leads={page.rows} phones={d.phones} v={v} me={d.me} team={d.team} />}
      {page.pages > 1 && <nav className="pager" aria-label="Pages">
        {page.page > 1 && <Link className="btn" href={link({ page: String(page.page - 1) })}>Previous</Link>}
        <span>Page {page.page} of {page.pages}, {found.toLocaleString('en-IN')} leads</span>
        {page.page < page.pages && <Link className="btn" href={link({ page: String(page.page + 1) })}>Next</Link>}
      </nav>}
    </main>
  );
}
