// Apollo.io helpers for the pipeline worker. Pure: no imports, no env, no network,
// so the app's vitest suite can cover them (lib/__tests__/apollo.test.ts).
//
// Credit use (Apollo docs, 2026-12): company search = 1 credit per page; people search = 0;
// bulk people match = 1 credit per matched person for work email/demographics (+8 per mobile, which we never ask for).

export const APOLLO_BASE = 'https://api.apollo.io/api/v1';
export const MAX_PEOPLE_PER_COMPANY = 3;
// Who a solar developer wants to talk to, most senior first.
export const SENIORITIES = ['owner', 'founder', 'c_suite', 'partner', 'vp', 'head', 'director', 'manager'] as const;
const RANK: Record<string, number> = { owner: 0, founder: 0, c_suite: 1, partner: 1, vp: 2, head: 3, director: 3, manager: 4 };

export type ApolloOrg = {
  id: string; name: string; website: string | null; domain: string | null; linkedin_url: string | null; phone: string | null;
  city: string | null; state: string | null; employees: number | null; industry: string | null; founded_year: number | null;
};
export type ApolloMatch = 'found' | 'possible' | 'not found';
export type PersonPreview = { id: string; title: string | null; seniority: string | null; has_email: boolean };
export type ApolloPerson = {
  apollo_person_id: string; name: string | null; first_name: string | null; last_name: string | null; title: string | null;
  seniority: string | null; email: string | null; email_status: string | null; phone: string | null; linkedin_url: string | null; city: string | null;
};

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});

/** Apollo answers 422 "You have insufficient credits!" (or 402) when the plan's credits are used up. Other 422s are ordinary bad requests. */
export function outOfCredits(status: number, body: unknown): boolean {
  return status === 402 || (status === 422 && /insufficient credits/i.test(JSON.stringify(body ?? '')));
}

/** Only http(s) links are kept; anything else (javascript:, data:) is dropped. */
export function safeHttpUrl(u: unknown): string | null {
  const s = str(u);
  if (!s) return null;
  try { const url = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`); return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null; }
  catch { return null; }
}

/** Same clean-up the Google step uses: drop "M/S" and anything after " - ". */
export const cleanName = (n: string) => n.replace(/^M\s*\/\s*S\.?\s*/i, '').split(' - ')[0].trim();

export function companySearchBody(name: string) {
  return { q_organization_name: cleanName(name), organization_locations: ['Tamil Nadu, India'], page: 1, per_page: 5 };
}

export function parseOrgs(body: unknown): ApolloOrg[] {
  const b = obj(body);
  const list = (Array.isArray(b.organizations) ? b.organizations : []).concat(Array.isArray(b.accounts) ? b.accounts : []);
  const out: ApolloOrg[] = [];
  for (const raw of list) {
    const o = obj(raw), id = str(o.id) ?? str(o.organization_id), name = str(o.name);
    if (!id || !name) continue;
    const pp = obj(o.primary_phone);
    out.push({ id, name, website: safeHttpUrl(o.website_url), domain: str(o.primary_domain), linkedin_url: safeHttpUrl(o.linkedin_url),
      phone: str(pp.sanitized_number) ?? str(o.sanitized_phone) ?? str(pp.number) ?? str(o.phone),
      city: str(o.city), state: str(o.state), employees: num(o.estimated_num_employees), industry: str(o.industry), founded_year: num(o.founded_year) });
  }
  return out;
}

/**
 * Best Apollo company for a lead. `sim` is the pipeline's own name similarity (0..1).
 * found: name similarity >= 0.85 and the company is in Tamil Nadu (or Apollo has no state);
 * possible: >= 0.7. Only `found` goes on to the people step, so credits are not spent on guesses.
 */
export function pickOrg(leadName: string, orgs: ApolloOrg[], sim: (a: string, b: string) => number):
  { org: ApolloOrg | null; similarity: number | null; match: ApolloMatch } {
  let best: ApolloOrg | null = null, bestSim = -1;
  for (const o of orgs) { const s = sim(leadName, o.name); if (s > bestSim) { best = o; bestSim = s; } }
  if (!best) return { org: null, similarity: null, match: 'not found' };
  const s = Math.round(bestSim * 100) / 100;
  const inTN = !best.state || /tamil\s*nadu/i.test(best.state);
  const match: ApolloMatch = s >= 0.85 && inTN ? 'found' : s >= 0.7 ? 'possible' : 'not found';
  return { org: match === 'not found' ? null : best, similarity: s, match };
}

export function peopleSearchBody(orgId: string) {
  return { organization_ids: [orgId], person_seniorities: [...SENIORITIES], page: 1, per_page: 10 };
}

export function parsePeopleSearch(body: unknown): PersonPreview[] {
  const people = obj(body).people;
  if (!Array.isArray(people)) return [];
  return people.map((raw) => {
    const p = obj(raw);
    return { id: str(p.id) ?? '', title: str(p.title), seniority: str(p.seniority), has_email: p.has_email === true };
  }).filter((p) => p.id);
}

/** Most senior first, people Apollo has an email for ahead of those it does not; at most `n`. */
export function choosePeople(list: PersonPreview[], n = MAX_PEOPLE_PER_COMPANY): PersonPreview[] {
  const rank = (p: PersonPreview) => (RANK[p.seniority ?? ''] ?? 9) * 2 + (p.has_email ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(0, n));
}

export function bulkMatchBody(ids: string[]) {
  return { details: ids.slice(0, 10).map((id) => ({ id })), reveal_personal_emails: false, reveal_phone_number: false };
}

/** Apollo puts a placeholder address in `email` when it is locked; never store that. */
export function usableEmail(e: unknown): string | null {
  const s = str(e)?.toLowerCase() ?? null;
  if (!s || s.includes('email_not_unlocked') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}

export function parseBulkMatch(body: unknown): ApolloPerson[] {
  const matches = obj(body).matches;
  if (!Array.isArray(matches)) return [];
  const out: ApolloPerson[] = [];
  for (const raw of matches) {
    if (!raw) continue; // unmatched people come back as null
    const p = obj(raw), id = str(p.id);
    if (!id) continue;
    const phones = Array.isArray(p.phone_numbers) ? p.phone_numbers.map(obj) : [];
    const email = usableEmail(p.email);
    out.push({ apollo_person_id: id, name: str(p.name), first_name: str(p.first_name), last_name: str(p.last_name), title: str(p.title),
      seniority: str(p.seniority), email, email_status: email ? str(p.email_status) : null,
      phone: phones.map((x) => str(x.sanitized_number) ?? str(x.raw_number)).find(Boolean) ?? null,
      linkedin_url: safeHttpUrl(p.linkedin_url), city: str(p.city) });
  }
  return out;
}
