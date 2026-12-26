import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NOT_AT_SEA } from '../../core/stations/stations';
import { HOME_IDS, cellKeys, fetchCell, parseCell, parseIndex, parseUs, sources } from './relay';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')) as unknown;

describe('the station helper’s files', () => {
  it('reads BC snow stations with their provider’s notice (Dec 21, 2026)', () => {
    const list = parseCell(fixture('cell-125_45-2026-12-21.json'));
    const july = list.find((s) => s.station.name === 'July Mountain')!;
    expect(july.station).toMatchObject({ id: 'bc-snow:BC-ENV-ASW_1C45P', provider: 'BC-ENV', sourceId: 'bc-snow', elevation: 1860 });
    expect(july.station.attribution).toMatch(/Ministry of Environment.*All rights reserved$/);
    // Kaden, Dec 21 2026 ("add humidity, visibility"): a reading carries both; rows from before then have neither.
    // Kaden, Dec 26 2026 (buoys "should be added like weather stations"): and what only a buoy measures.
    expect(july.latest).toEqual({ time: new Date('2026-12-21T21:00:00Z'), airTemp: -10, windSpeed: null, windDir: null, gust: null, precip1h: 0, snowDepth: 115, humidity: null, visibility: null, ...NOT_AT_SEA });
  });

  it('reads Swiss avalanche stations, credited to SLF', () => {
    const s = parseCell(fixture('cell-5_45-2026-12-21.json')).find((x) => x.station.id === 'slf:ZER1')!;
    expect(s.station).toMatchObject({ elevation: 3345, attribution: 'WSL Institute for Snow and Avalanche Research SLF', link: 'https://www.slf.ch' });
    expect(s.observations.length).toBeGreaterThan(20);
  });

  // Kaden, Dec 22, 2026: "Official would be any industry used station ... Someone's home setup ... can also be displayed".
  it('keeps Italy’s home stations apart from its official ones', () => {
    const at = { lat: 45.9, lon: 7.9, elev: null, rows: [[29966280, -5.5, 0.4, null, 4.7, 0, 79, null, null]] };
    const [official, home] = parseCell({ stations: [{ id: 'a', src: 'italy', name: 'Alagna-Bocchetta P.', by: 'Arpa Piemonte', ...at }, { id: 'b', src: 'italy-home', name: 'Home station', by: 'Home station', ...at }] });
    expect(official!.station).toMatchObject({ provider: 'Arpa Piemonte', attribution: 'Italy’s regional services, through MeteoHub (Agenzia ItaliaMeteo)' });
    expect([official!, home!].map((s) => HOME_IDS.has(s.station.sourceId))).toEqual([false, true]);
  });

  // Kaden, Dec 26, 2026: "Bouyus and weather stations in the water should be added like weather stations".
  it('reads a buoy: its waves and water, no height, and its own page', () => {
    const [buoy] = parseCell({ stations: [{ id: '46146', src: 'buoys', name: 'Halibut Bank buoy', by: 'Environment and Climate Change Canada', lat: 49.34, lon: -123.73, elev: null, rows: [[29971920, 8.6, 43.2, 100, 54, null, null, null, null, 1.7, 5, 8.1]] }] });
    expect(buoy!.station).toMatchObject({ id: 'buoys:46146', provider: 'Environment and Climate Change Canada', elevation: null, link: 'https://www.ndbc.noaa.gov/station_page.php?station=46146' });
    expect(buoy!.latest).toMatchObject({ windSpeed: 43.2, waveHeight: 1.7, wavePeriod: 5, waterTemp: 8.1 });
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
