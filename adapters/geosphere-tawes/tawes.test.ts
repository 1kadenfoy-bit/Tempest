import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchSeries, latestUrl, parseReadings, parseStations } from './tawes';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')) as unknown;

describe('GeoSphere Austria stations', () => {
  it('reads the list, names in ordinary case (Dec 21, 2026)', () => {
    const s = parseStations(fixture('metadata-2026-12-21.json')).find((x) => x.id === 'geosphere-tawes:11266')!;
    expect(s).toMatchObject({ name: 'Achenkirch Campingplatz', elevation: 931, provider: 'GeoSphere Austria' });
    expect(parseStations(null)).toEqual([]);
  });

  it('reads the newest readings: m/s to km/h, ten minutes of rain never passed off as an hour', () => {
    const o = parseReadings(fixture('latest-2026-12-21.json')).get('geosphere-tawes:11343')![0]!;
    expect(o).toMatchObject({ airTemp: -9, windDir: 181, precip1h: null, snowDepth: null });
    expect(o.windSpeed).toBeCloseTo(10.08, 5);
    expect(latestUrl(['geosphere-tawes:11343', 'geosphere-tawes:11266'])).toContain('station_ids=11343%2C11266');
  });

  it('the chart: one reading an hour, precipitation the sum of the hour’s six', async () => {
    const got = await fetchSeries('geosphere-tawes:11266', new Date('2026-12-21T13:00:00Z'), new Date('2026-12-21T15:00:00Z'),
      () => Promise.resolve(new Response(JSON.stringify(fixture('series-11266-2026-12-21.json')))));
    expect(got.map((o) => o.time.getUTCHours())).toEqual([12, 13, 14, 15]);
    expect(got[1]!.precip1h).not.toBeNull();
  });
});
