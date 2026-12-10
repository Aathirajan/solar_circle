import { describe, expect, it } from 'vitest';
import { areaNames, areaTitle, areaTooltip, footprintPath, maskName, monthYear, mwpText, regionOf } from '../territory';

describe('territory display helpers', () => {
  it('cleans post-office suffixes', () => {
    expect(areaNames('Veeraraghavapuram BO; Ayapakkam BO; Thiruverkadu SO')).toEqual(['Veeraraghavapuram', 'Ayapakkam', 'Thiruverkadu']);
    expect(areaNames('Vadapalani S.O')).toEqual(['Vadapalani']);
    expect(areaNames('Avadi Camp HO')).toEqual(['Avadi Camp']);
    expect(areaNames(null)).toEqual([]);
  });
  it('puts the area first and maps Chennai-metro corporations to one region', () => {
    expect(areaTitle('Vadapalani S.O', 'Avadi')).toBe('Vadapalani, Chennai region');
    expect(areaTitle('Peelamedu SO', 'Coimbatore')).toBe('Peelamedu, Coimbatore');
    expect(areaTitle(null, 'Salem')).toBe('Salem');
    expect(regionOf('Tambaram')).toBe('Chennai region');
    expect(areaTooltip('A BO; B SO', 'Madurai')).toBe('A, B · Madurai');
  });
  it('never prints 0 MWp', () => {
    expect(mwpText(0)).toBe('not yet sized');
    expect(mwpText(null)).toBe('not yet sized');
    expect(mwpText(40)).toBe('<0.1 MWp');
    expect(mwpText(1487)).toBe('1.5 MWp');
  });
  it('formats month and year in a fixed locale', () => {
    expect(monthYear('2026-11-28')).toBe('November 2026');
    expect(monthYear('nope')).toBeNull();
  });
  it('never returns the full company name', () => {
    const m = maskName('Sri Ganesh Textiles Pvt Ltd');
    expect(m.shown).toBe('Sr');
    expect(m.shown + m.hidden).not.toContain('Ganesh');
    expect(maskName('M/s. Kovai Castings').shown).toBe('Ko');
    expect(maskName('M/S Kovai Castings').shown).toBe('Ko');
  });
  it('draws a footprint inside the box', () => {
    const d = footprintPath([[[80, 13], [80.001, 13], [80.001, 13.0005], [80, 13.0005], [80, 13]]]);
    expect(d).toMatch(/^M[\d. L]+Z$/);
    expect(footprintPath([])).toBeNull();
  });
});
