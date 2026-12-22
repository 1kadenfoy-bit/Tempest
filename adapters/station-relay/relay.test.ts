import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cellKeys, fetchCell, parseCell, parseIndex, parseUs, sources } from './relay';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')) as unknown;

describe('the station helper’s files', () => {
  it('reads BC snow stations with their provider’s notice (Dec 21, 2026)', () => {
    const list = parseCell(fixture('cell-125_45-2026-12-21.json'));
    const july = list.find((s) => s.station.name === 'July Mountain')!;
    expect(july.station).toMatchObject({ id: 'bc-snow:BC-ENV-ASW_1C45P', provider: 'BC-ENV', sourceId: 'bc-snow', elevation: 1860 });
    expect(july.station.attribution).toMatch(/Ministry of Environment.*All rights reserved$/);
    // Kaden, Dec 21 2026 ("add humidity, visibility"): a reading carries both; rows from before then have neither.
    expect(july.latest).toEqual({ time: new Date('2026-12-21T21:00:00Z'), airTemp: -10, windSpeed: null, windDir: null, gust: null, precip1h: 0, snowDepth: 115, humidity: null, visibility: null });
  });

  it('reads Swiss avalanche stations, credited to SLF', () => {
    const s = parseCell(fixture('cell-5_45-2026-12-21.json')).find((x) => x.station.id === 'slf:ZER1')!;
    expect(s.station).toMatchObject({ elevation: 3345, attribution: 'WSL Institute for Snow and Avalanche Research SLF', link: 'https://www.slf.ch' });
    expect(s.observations.length).toBeGreaterThan(20);
  });

  it('leaves out networks it does not know, and survives an empty or odd file', () => {
    expect(parseCell({ stations: [{ id: 'X', src: 'new-network', lat: 1, lon: 1, rows: [] }, null, { src: 'slf' }].filter(Boolean) })).toEqual([]);
    expect(parseCell(null)).toEqual([]);
    expect(parseIndex(null).cells.size).toBe(0);
    expect(parseIndex({ cells: ['5_45'], us: null }).cells.has('5_45')).toBe(true);
    expect(parseUs(null)).toEqual({ nws: [], snotel: [] });
  });

  it('names the 5° cells a view touches, across the 180° line too', () => {
    expect(cellKeys([-123.8, 49.3, -122.3, 50.4])).toEqual(['-125_45', '-125_50']);
    expect(cellKeys([178, -18, 182, -16])).toEqual(['175_-20', '-180_-20']);
  });

  it('throws when the helper’s files cannot be reached', async () => {
    await expect(fetchCell('5_45', () => Promise.resolve(new Response('', { status: 500 })))).rejects.toThrow('HTTP 500');
  });

  it('gives every network a licence, a credit and a link', () => {
    for (const s of sources) { expect(s.licence).not.toBe(''); expect(s.attribution).not.toBe(''); expect(s.link).toMatch(/^https:/); }
  });
});
