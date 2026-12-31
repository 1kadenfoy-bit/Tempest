// Area: weather
import { describe, expect, it } from 'vitest';
import { fetchGauge, gaugeUrl, parseFlows, provinceUrl } from '../eccc-hydrometric/flows';
import { basinUrl, MELT_PER_DEGREE, parseBasin } from '../openmeteo-api/basin';
import { fetchGauges } from '../river-lines/lines';
import { fetchForecast, parseForecast, parsePast } from './forecast';

describe('live gauges', () => {
  const f = (id: string, DATETIME: string, LEVEL: unknown, DISCHARGE: unknown) => ({ properties: { STATION_NUMBER: id, DATETIME, LEVEL, DISCHARGE } });
  it('come by gauge, oldest first, without empty readings', () => {
    const got = parseFlows({ features: [f('a', '2026-12-26T19:00:00Z', 2, 70), f('a', '2026-12-26T18:00:00Z', 1.9, null), f('a', '2026-12-26T17:00:00Z', null, null), f('b', 'soon', 1, 1), f('c', '2026-12-26T18:00:00Z', 1, -4)] });
    expect(got.get('a')!.map((r) => r.level)).toEqual([1.9, 2]);
    expect(got.has('b')).toBe(false);
    expect(got.get('c')![0]!.flow).toBeNull();
    expect(() => parseFlows({ error: 'busy' })).toThrow();
  });
  it('are asked for by the quarter hour, so one answer serves many', () => {
    expect(provinceUrl('BC', new Date('2026-12-26T18:01:00Z'))).toBe(provinceUrl('BC', new Date('2026-12-26T18:14:00Z')));
    expect(gaugeUrl('08GA022', new Date('2026-12-26T18:01:00Z'))).toContain('STATION_NUMBER=08GA022&datetime=2026-12-26T18:00:00Z/..');
  });
  it('a refusal is an error, not an empty river', async () => { await expect(fetchGauge('x', new Date(0), async () => new Response('', { status: 503 }))).rejects.toThrow('503'); });
});

describe('the helper’s files', () => {
  it('a forecast needs its flow and both bounds', () => {
    const ok = { issued: 1, from: 2, q: [1, 2], lo: [1, 1], hi: [2, 3] };
    expect([...parseForecast({ step: 3, gauges: { a: ok, b: { ...ok, hi: [1] }, c: { ...ok, from: 'x' } } }).keys()]).toEqual(['a']);
    expect(() => parseForecast({})).toThrow();
  });
  it('past hours keep their gaps', () => {
    expect(parsePast({ from: 5, gauges: { a: [[1, null], [null, 3]] } }).get('a')).toEqual({ from: 5, level: [1, null], flow: [null, 3] });
    expect(() => parsePast({ gauges: {} })).toThrow();
  });
  it('a missing file is an error', async () => { await expect(fetchForecast(async () => new Response('', { status: 404 }))).rejects.toThrow('404'); });
  it('the gauges’ list is read from the app’s own files', async () => {
    let asked = '';
    await fetchGauges('/Tempest/', async (u) => { asked = String(u); return Response.json({ gauges: [] }); }).catch(() => []);
    expect(asked).toBe('/Tempest/rivers/gauges.json');
  });
});

describe('what feeds a river', () => {
  const points = [[50, -123, 3], [50.5, -123.5, 1]], time = [0, 3600, 7200];
  const place = (precipitation: (number | null)[], snowfall: number[], temp: number, depth: number) => ({ hourly: { time, precipitation, snowfall, temperature_2m: [temp, temp, temp], snow_depth: [depth, depth, depth] } });
  it('is rain, melt and new snow, each part of the land by its share', () => {
    const w = parseBasin([place([4, 4, 4], [0, 0, 0], 8, 1), place([4, 4, null], [2.8, 2.8, 0], -5, 1)], points);
    expect(w.rain.length).toBe(2);
    expect(w.rain[0]).toBeCloseTo(3);
    expect(w.snow[0]).toBeCloseTo(1);
    expect(w.melt[0]).toBeCloseTo((0.75 * 8 * MELT_PER_DEGREE) / 24);
  });
  it('bare ground melts nothing, and half an answer is refused', () => {
    expect(parseBasin([place([0, 0, 0], [0, 0, 0], 8, 0), place([0, 0, 0], [0, 0, 0], 8, 0)], points).melt).toEqual([0, 0, 0]);
    expect(() => parseBasin([place([0], [0], 0, 0)], points)).toThrow();
    expect(basinUrl(points)).toContain('latitude=50,50.5&longitude=-123,-123.5');
  });
});
