import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchLatest, latestUrl, parseObservation, parseSeries, seriesUrl, station } from './nws';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')) as { properties: Record<string, unknown> };
const alpental = station(['ALP55', 'Alpental Summit', 47.4388, -121.4426, 1667, 'MesoWest']);

describe('National Weather Service stations', () => {
  it('reads a ski area’s newest reading (Alpental Summit, Dec 21, 2026); a missing gust stays missing', () => {
    const f = fixture('latest-ALP55-2026-12-21.json');
    const o = parseObservation(f)!;
    expect(o.time.toISOString()).toBe(new Date(String(f.properties.timestamp)).toISOString());
    expect(o.airTemp).toBeLessThan(0);
    expect(o.windSpeed).not.toBeNull();
    expect(o.snowDepth).toBeNull();
    expect(parseObservation({ properties: { timestamp: 'x' } })).toBeNull();
  });

  it('takes no value in a unit it does not know', () => {
    expect(parseObservation({ properties: { timestamp: '2026-12-21T23:00:00Z', temperature: { unitCode: 'wmoUnit:degF', value: 30 } } })!.airTemp).toBeNull();
  });

  it('asks by station, and gives one reading an hour, oldest first', () => {
    expect(latestUrl(alpental.id)).toBe('https://api.weather.gov/stations/ALP55/observations/latest');
    expect(seriesUrl(alpental.id, new Date('2026-12-19T23:00:00Z'))).toBe('https://api.weather.gov/stations/ALP55/observations?start=2026-12-19T23%3A00%3A00Z&limit=500');
    const f = (t: string, c: number) => ({ properties: { timestamp: t, temperature: { unitCode: 'wmoUnit:degC', value: c } } });
    expect(parseSeries({ features: [f('2026-12-21T23:05:00Z', 3), f('2026-12-21T22:55:00Z', 2), f('2026-12-21T22:00:00Z', 1)] }).map((o) => o.airTemp)).toEqual([2, 3]);
  });

  it('a station without readings (404) has none; a refusal is an error', async () => {
    expect(await fetchLatest(alpental.id, () => Promise.resolve(new Response('', { status: 404 })))).toBeNull();
    await expect(fetchLatest(alpental.id, () => Promise.resolve(new Response('', { status: 503 })))).rejects.toThrow('HTTP 503');
  });
});
