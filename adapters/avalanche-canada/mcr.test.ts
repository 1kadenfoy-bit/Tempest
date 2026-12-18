// Area: weather
import { describe, expect, it } from 'vitest';
import { mcrUrl, parseReport, parseReports, source } from './mcr';
import list from './fixtures/mcr-2026-12-18.json';

describe('Mountain Conditions Reports (as published Dec 18, 2026)', () => {
  it('reads each report with its author, place, photos and link', () => {
    expect(mcrUrl()).toBe('https://api.avalanche.ca/mcr');
    expect(source.attribution).toContain('mountainconditions.ca');
    const r = parseReport(list[0])!;
    expect(r).toMatchObject({
      id: 'mcr-6173', kind: 'mcr', title: 'Trench warfare', date: '2026-12-05', author: 'Matt Stelmaschuk',
      credentials: 'ACMG Ski Guide, CAA Avalanche Professional · ACMG', region: 'Bearpaw Ridge',
      lat: 54.012937558073, lon: -121.53699082399, link: 'https://mountainconditions.ca/reports/trench-warfare',
    });
    expect(r.html).toContain('Pass Lake FSR');
    expect(r.images).toEqual([{ url: 'https://mountainconditions.ca/content/images/reports/20261205_133540.jpg', width: 0, height: 0 }]);
    // Entities in plain fields are read as text.
    expect(parseReports(list, 31, new Date('2026-12-18T05:00:00Z')).some((x) => x.credentials?.includes('Ski & Hiking Guide'))).toBe(true);
  });

  it('keeps the last days asked, newest first, and skips reports without a place or a date', () => {
    const now = new Date('2026-12-18T05:00:00Z');
    expect(parseReports(list, 31, now)).toHaveLength(8);
    const week = parseReports(list, 7, now);
    expect(week.map((r) => r.date)).toEqual(['2026-12-15', '2026-12-11']);
    expect(parseReport({ id: 1, location: [], dates: ['2026-12-01T00:00:00Z'] })).toBeNull();
    expect(parseReport({ id: 1, location: [-120, 50], dates: [] })).toBeNull();
    expect(parseReports(null, 7, now)).toEqual([]);
  });
});
