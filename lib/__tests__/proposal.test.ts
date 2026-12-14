import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('../supabase/server', () => ({ authClient: vi.fn() }));
import { brandColor, calculate, yearlyKwh, contrast, inkOn, logoCandidates, outlinePath, parseBrandKit, parseHex, parseLogo, parseProposal, startingKwp, stylesheets, visibleOn } from '../proposal-pure';
import { isPublicIp } from '../public-ip';
import { ourBrand } from '../proposal';

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');

describe('proposal maths', () => {
  it('computes cost, savings and payback', () => {
    const r = calculate({ kwp: 100, pricePerKwp: 40_000, tariff: 8, yieldKwh: 1500 });
    expect(r.kwhYear).toBe(150_000);
    expect(r.cost).toBe(4_000_000);
    expect(r.savingsYear1).toBe(1_200_000);
    expect(r.paybackYears).toBeGreaterThan(3.33);
    expect(r.paybackYears).toBeLessThan(3.45);
    expect(r.cumulative).toHaveLength(11);
    expect(r.cumulative![0]).toBe(-4_000_000);
  });
  it('never invents cost, savings or payback when an input is missing', () => {
    expect(calculate({ kwp: 100, pricePerKwp: null, tariff: 8, yieldKwh: 1500 })).toMatchObject({ cost: null, paybackYears: null, cumulative: null });
    expect(calculate({ kwp: 100, pricePerKwp: 4e4, tariff: null, yieldKwh: 1500 })).toMatchObject({ savingsYear1: null, paybackYears: null });
    expect(calculate({ kwp: null, pricePerKwp: 4e4, tariff: 8, yieldKwh: 1500 })).toMatchObject({ kwhYear: null, cost: null });
  });
  it('starts from our own roof estimate, never a size capped by Google Solar', () => {
    expect(startingKwp({ planning_kwp: 300, roof_est_kwp: 300 })).toBe(300);
    expect(startingKwp({ planning_kwp: 250, roof_est_kwp: 300 })).toBeNull();
    expect(startingKwp({ planning_kwp: null, roof_est_kwp: null })).toBeNull();
  });
});

describe('brand inputs', () => {
  it('normalises colours and keeps text readable on any of them', () => {
    expect(parseHex('#ABC')).toBe('#aabbcc');
    expect(parseHex('red')).toBeNull();
    for (const c of ['#0a3b2a', '#b8e62e', '#ffffff', '#000000', '#808080', '#e11d48', '#f2b705']) expect(contrast(inkOn(c), c)).toBeGreaterThanOrEqual(4);
    expect(visibleOn('#0a3b2b', '#0a3b2a')).toBe('#ffffff');
  });
  it('accepts real images only, whatever the label says', () => {
    expect(parseLogo('')).toBeNull();
    expect(parseLogo(PNG)).toBe(PNG);
    const html = Buffer.from('<html><script>1</script>').toString('base64');
    expect(() => parseLogo(`data:image/png;base64,${html}`)).toThrow('logo must be');
    expect(() => parseLogo('https://example.com/x.png')).toThrow('logo must be');
    expect(() => parseLogo('data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300_001)]).toString('base64'))).toThrow();
  });
  it('validates both forms', () => {
    expect(parseProposal(fd({ client_name: ' ACME ', kwp: '1,200', client_color: '#F00' }))).toMatchObject({ client_name: 'ACME', kwp: 1200, client_color: '#ff0000', tariff: null });
    expect(() => parseProposal(fd({ kwp: '-5' }))).toThrow('system size');
    expect(() => parseProposal(fd({ valid_until: 'soon' }))).toThrow('valid-until');
    expect(() => parseBrandKit(fd({ primary_color: 'url(x)' }))).toThrow('colours');
  });
  it('puts the SolarCircle name on proposals only for SolarCircle admins', () => {
    expect(ourBrand({ isAdmin: true, personal: true, orgName: 'a@b.c' }, null)).toMatchObject({ company_name: 'SolarCircle', logo: '/brand/solarcircle-logo-on-light.svg' });
    expect(ourBrand({ isAdmin: false, personal: true, orgName: 'a@b.c' }, null)).toMatchObject({ company_name: 'Your company', logo: null });
    expect(ourBrand({ isAdmin: false, personal: false, orgName: 'Sunpeak' }, null).company_name).toBe('Sunpeak');
  });
});

describe('reading a client website', () => {
  const html = `<meta name="theme-color" content="#ffffff"><link rel="stylesheet" href="/a.css"><link rel=stylesheet href="https://cdn.other.com/b.css">
    <link rel="icon" href="/fav.png"><img src="/clients/logo-tata.png" class="client-logo"><img class="site-logo" src="img/mark.png"><img src="javascript:alert(1)" alt="logo">`;
  it('prefers the site logo over client strips and icons, and drops odd addresses', () => {
    expect(logoCandidates(html, 'https://acme.in/home/')).toEqual(['https://acme.in/home/img/mark.png', 'https://acme.in/fav.png']);
    expect(stylesheets(html, 'https://acme.in/')).toEqual(['https://acme.in/a.css']);
  });
  it('takes the most used real colour, not white or grey', () => {
    expect(brandColor(html, 'a{color:#333}b{color:#d32f2f}c{background:#d32f2f;border:1px solid #1565c0}')).toBe('#d32f2f');
    expect(brandColor('<p>', 'a{color:#777;background:#fff}')).toBeNull();
    expect(brandColor('<p>', 'a{color:#0d6efd}b{color:#0d6efd}c{color:#005226}')).toBe('#005226');
  });
  it('never connects to private addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::', 'nonsense']) expect(isPublicIp(ip), ip).toBe(false);
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) expect(isPublicIp(ip), ip).toBe(true);
  });
});

it('draws the roof outline to scale', () => {
  const o = outlinePath({ coordinates: [[[[77, 11], [77.001, 11], [77.001, 11.001], [77, 11.001], [77, 11]]]] }, 100, 100)!;
  expect(o.d.startsWith('M')).toBe(true);
  expect(o.metres * 100).toBeCloseTo(111.32, 1);
});

describe('yearly energy beside a system size', () => {
  it('follows the size shown, so the two figures always agree', () => {
    expect(yearlyKwh(220)).toBe(319_000);
    expect(yearlyKwh(null)).toBeNull();
    expect(yearlyKwh(0)).toBeNull();
  });
});
