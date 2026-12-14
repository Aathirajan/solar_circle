import { describe, expect, it } from 'vitest';
import {
  bulkMatchBody, choosePeople, cleanName, companySearchBody, outOfCredits, parseBulkMatch, parseOrgs, parsePeopleSearch, pickOrg, safeHttpUrl, usableEmail,
} from '../../supabase/functions/pipeline-worker/apollo';

const exact = (a: string, b: string) => (cleanName(a).toUpperCase() === cleanName(b).toUpperCase() ? 1 : 0.5);

describe('apollo helpers', () => {
  it('builds a Tamil Nadu company search from a cleaned name', () => {
    expect(companySearchBody('M/S. SRI RAM TEXTILES - UNIT 2')).toEqual({
      q_organization_name: 'SRI RAM TEXTILES', organization_locations: ['Tamil Nadu, India'], page: 1, per_page: 5 });
  });

  it('parses organizations and keeps only http(s) links', () => {
    const orgs = parseOrgs({ organizations: [
      { id: 'o1', name: 'Sri Ram Textiles', website_url: 'http://sriram.in', primary_domain: 'sriram.in', linkedin_url: 'javascript:alert(1)',
        primary_phone: { number: '+91 422 123 4567', sanitized_number: '+914221234567' }, city: 'Coimbatore', state: 'Tamil Nadu', estimated_num_employees: 120 },
      { name: 'no id' }, null] });
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toMatchObject({ id: 'o1', website: 'http://sriram.in/', linkedin_url: null, phone: '+914221234567', employees: 120 });
    expect(parseOrgs(null)).toEqual([]);
  });

  it('only calls a company found when the name matches and it is in Tamil Nadu', () => {
    const tn = parseOrgs({ organizations: [{ id: 'a', name: 'Sri Ram Textiles', state: 'Tamil Nadu' }] });
    expect(pickOrg('SRI RAM TEXTILES', tn, exact).match).toBe('found');
    const ka = parseOrgs({ organizations: [{ id: 'a', name: 'Sri Ram Textiles', state: 'Karnataka' }] });
    expect(pickOrg('SRI RAM TEXTILES', ka, exact)).toMatchObject({ match: 'possible', similarity: 1 });
    expect(pickOrg('SRI RAM TEXTILES', [], exact)).toEqual({ org: null, similarity: null, match: 'not found' });
    expect(pickOrg('SRI RAM TEXTILES', tn, () => 0.3).org).toBeNull();
  });

  it('picks the most senior people, those with email first, at most three', () => {
    const list = parsePeopleSearch({ people: [
      { id: 'm', seniority: 'manager', has_email: true }, { id: 'o', seniority: 'owner', has_email: false },
      { id: 'd', seniority: 'director', has_email: true }, { id: 'c', seniority: 'c_suite', has_email: true }, { seniority: 'owner' }] });
    expect(list).toHaveLength(4);
    expect(choosePeople(list).map((p) => p.id)).toEqual(['o', 'c', 'd']);
    expect(choosePeople(list, 0)).toEqual([]);
  });

  it('never asks Apollo to reveal personal emails or mobiles, and sends at most ten ids', () => {
    const b = bulkMatchBody(Array.from({ length: 12 }, (_, i) => `p${i}`));
    expect(b.details).toHaveLength(10);
    expect(b.reveal_personal_emails).toBe(false);
    expect(b.reveal_phone_number).toBe(false);
  });

  it('drops locked placeholder emails and skips unmatched people', () => {
    expect(usableEmail('email_not_unlocked@domain.com')).toBeNull();
    expect(usableEmail('not an email')).toBeNull();
    expect(usableEmail(' Ravi@SriRam.in ')).toBe('ravi@sriram.in');
    const people = parseBulkMatch({ matches: [null,
      { id: 'p1', name: 'Ravi K', title: 'Managing Director', seniority: 'owner', email: 'ravi@sriram.in', email_status: 'verified',
        phone_numbers: [{ sanitized_number: '+919800000000' }], linkedin_url: 'https://linkedin.com/in/ravi' },
      { id: 'p2', email: 'email_not_unlocked@domain.com', email_status: 'verified' }] });
    expect(people).toHaveLength(2);
    expect(people[0]).toMatchObject({ apollo_person_id: 'p1', email: 'ravi@sriram.in', email_status: 'verified', phone: '+919800000000' });
    expect(people[1]).toMatchObject({ email: null, email_status: null });
  });

  it('tells used-up credits apart from other refusals', () => {
    expect(outOfCredits(422, { error: "You have insufficient credits! <a href='https://app.apollo.io/'>Upgrade</a>" })).toBe(true);
    expect(outOfCredits(402, null)).toBe(true);
    expect(outOfCredits(422, { error: 'Invalid parameters' })).toBe(false);
    expect(outOfCredits(429, { error: 'insufficient credits' })).toBe(false);
    expect(outOfCredits(200, { organizations: [] })).toBe(false);
  });

  it('safeHttpUrl accepts bare domains and rejects other schemes', () => {
    expect(safeHttpUrl('sriram.in')).toBe('http://sriram.in/');
    expect(safeHttpUrl('data:text/html,x')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
  });
});
