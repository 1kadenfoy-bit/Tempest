// Area: data
import { describe, expect, it } from 'vitest';
import { fetchObserved, identifyUrl, parseIdentify, parseServiceDate } from './observed';

const file = (footprint: number, name: string, inches: string, end: string) => [
  { layerId: footprint, attributes: { name, idp_issueddate: end } },
  { layerId: footprint + 1, attributes: { name, 'Service Pixel Value': inches } },
];
const DAY = '12/30/2026 12:00:00 PM';
// Near Mount Rainier, as answered on Dec 31, 2026.
const rainier = [
  ...file(3, 'nws_precip_since12z_conus', '-10000', '12/31/2026 3:00:00 AM'),
  ...file(31, 'nws_precip_1day_conus', '0.448819', DAY),
  ...file(35, 'nws_precip_last2days_conus', '0.598425', DAY),
];

describe('US river forecast centres’ precipitation', () => {
  it('asks once for the point and its totals', () => {
    const u = new URL(identifyUrl(46.8, -121.7));
    expect(JSON.parse(u.searchParams.get('geometry')!)).toEqual({ x: -121.7, y: 46.8 });
    expect(u.searchParams.get('layers')).toBe('all:3,4,31,32,35,36');
  });
  it('reads the service’s dates as UTC', () => {
    expect(parseServiceDate(DAY)?.toISOString()).toBe('2026-12-30T12:00:00.000Z');
    expect(parseServiceDate('12/31/2026 12:05:40 AM')?.toISOString()).toBe('2026-12-31T00:05:40.000Z');
    expect(parseServiceDate('Null')).toBeNull();
  });
  it('gives the two days in mm, and nothing for the hours no centre has done', () => {
    const got = parseIdentify({ results: rainier });
    expect(got.map((p) => [p.end.toISOString(), p.hours, +p.mm.toFixed(1)])).toEqual([
      ['2026-12-29T12:00:00.000Z', 24, 3.8], ['2026-12-30T12:00:00.000Z', 24, 11.4],
    ]);
  });
  it('adds the hours since then where a centre has them', () => {
    const got = parseIdentify({ results: [...file(3, 'east', '0.1', '12/31/2026 3:00:00 AM'), ...file(31, 'd', '0', DAY)] });
    expect(got.map((p) => [p.end.toISOString(), p.hours, p.prelim])).toEqual([['2026-12-30T12:00:00.000Z', 24, false], ['2026-12-31T03:00:00.000Z', 15, true]]);
  });
  it('leaves out the day before while its two files end at different times', () => {
    expect(parseIdentify({ results: [...file(31, 'd', '1', '12/31/2026 12:00:00 PM'), ...file(35, 't', '3', DAY)] })).toHaveLength(1);
  });
  it('takes the file that has a value where two outlines overlap', () => {
    const got = parseIdentify({ results: [...file(31, 'conus', 'NoData', DAY), ...file(31, 'alaska', '0.79', '12/29/2026 12:00:00 PM')] });
    expect(got.map((p) => p.end.toISOString())).toEqual(['2026-12-29T12:00:00.000Z']);
  });
  it('says nothing where there is no estimate, and fails on a refusal', async () => {
    expect(parseIdentify({ results: file(31, 'd', 'NoData', DAY) })).toEqual([]);
    const busy = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    await expect(fetchObserved(46.8, -121.7, new Date(0), new Date(), busy)).rejects.toThrow('503');
  });
});
