// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atHour, bcTime, flowNumber, parseClever, parseDaily } from './forecast.mjs';
import { averages, clip, fitRating, fromAlbers, joinPieces, nameOf, record, simplify } from './lib.mjs';

const H = 3_600_000;
const file = (rows: string[]) => `CLEVER,ISSUED AT: 9:30 AM PST 2026-12-24\nDATE,HOUR,Q,LOWER,UPPER\n${rows.join('\n')}\n`;

describe('the forecast’s files', () => {
  it('are read in BC’s own time, every third hour', () => {
    const rows = Array.from({ length: 24 }, (_, h) => `2026-12-24,${h},${100 + h}.44,${90 + h},${120 + h}`), f = parseClever(file(rows));
    expect(f.issued).toBe(bcTime('2026-12-24', 9, 30));
    expect(f.from % 3).toBe(0);
    expect(f.q.length).toBe(8);
    expect(f.q[1]! - f.q[0]!).toBe(3);
    expect(f.lo[0]).toBeLessThan(f.q[0]!);
  });
  it('are refused when hours are missing or it is another page', () => {
    expect(() => parseClever('<html>Not found</html>')).toThrow('no issue time');
    expect(() => parseClever(file(['2026-12-24,2,1,1,1', '2026-12-24,20,1,1,1', '2026-12-25,2,1,1,1', '2026-12-24,5,1,1,1']))).toThrow();
  });
  it('summer time is an hour nearer', () => expect((bcTime('2026-07-01', 12) - Date.UTC(2026, 6, 1)) / H).toBe(19));
  it('three figures at most', () => expect([0.12345, 12.345, 123.4, 4567].map(flowNumber)).toEqual([0.123, 12.3, 123, 4570]));
});

it('an hour takes the reading nearest to it, and no flow below zero', () => {
  const at = (id: string, min: number, LEVEL: number | null, DISCHARGE: number | null) => ({ properties: { STATION_NUMBER: id, DATETIME: new Date(10 * H + min * 60_000).toISOString(), LEVEL, DISCHARGE } });
  const got = atHour([at('a', -5, 1, 10), at('a', 0, 1.234, 12.34), at('a', 5, 3, 30), at('b', 5, 2, -1)], 10);
  expect(got.get('a')).toEqual([1.23, 12.3]);
  expect(got.get('b')).toEqual([2, null]);
});

describe('a gauge’s record', () => {
  const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 24 * H).toISOString().slice(0, 10);
  it('is its days in order, and none when it is short', () => {
    const r = record(Array.from({ length: 1001 }, (_, i) => [day(i), null, i]))!;
    expect(r.pct[0]).toBe(0);
    expect(r.pct[4]).toBe(500);
    expect(r.pct.at(-1)).toBe(1000);
    expect(r.mon.length).toBe(12);
    expect(record(Array.from({ length: 300 }, (_, i) => [day(i), null, i]))).toBeNull();
  });
  it('gives the level of a flow within a few centimetres', () => {
    const rows = Array.from({ length: 1400 }, (_, i) => { const h = 1 + (i % 200) / 80; return [day(i), h, 8 * (h - 0.4) ** 2]; });
    const [a, b, h0, miss] = fitRating(rows)!;
    expect(miss).toBeLessThan(2);
    expect(h0! + Math.exp((Math.log(8 * 1.6 ** 2) - a!) / b!)).toBeCloseTo(2, 1);
  });
  it('is named as people say it', () => {
    expect(nameOf('SQUAMISH RIVER NEAR BRACKENDALE')).toEqual({ short: 'Squamish River', spot: 'near Brackendale' });
    expect(nameOf('B.B. CREEK')).toEqual({ short: 'B.B. Creek', spot: '' });
  });
});

it('the past year is each day’s flow on BC’s own date, without the days that have none', () => {
  const got = parseDaily('\ufeff ID,Date,Parameter,Value\r\n08A,2026-01-02T08:00:00Z,6,91.54,,,Final,,\r\n08A,2026-01-03T08:00:00Z,6,,,,Final,,\r\n08A,2026-01-04T08:00:00Z,47,5,,,Final,,\r\n');
  expect([...got.get('08A')!]).toEqual([[Date.UTC(2026, 0, 2) / (24 * H), 91.5]]);
  expect(parseDaily('<html>Busy</html>').size).toBe(0);
});
it('a month’s average is over all its years, and needs three', () => {
  const got = averages([['1950-01', 10], ['1951-01', 20], ['1952-01', 60], ['1952-02', 5], ['1949-03', null]])!;
  expect(got.avg.slice(0, 2)).toEqual([[30, 3], null]);
  expect(got.since).toBe(1950);
  expect(averages([['1950-01', null]])).toBeNull();
});

it('the file that comes with the app holds what the layer reads', () => {
  const { gauges } = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')) as { gauges: { id: string; lat: number; lon: number; pct?: number[]; avg?: (number[] | null)[]; rate?: number[]; basin?: number[][] }[] };
  expect(gauges.length).toBeGreaterThan(400);
  expect(new Set(gauges.map((g) => g.id)).size).toBe(gauges.length);
  for (const g of gauges) {
    expect(g.lat > 48 && g.lat < 60.1 && g.lon > -139.1 && g.lon < -114, g.id).toBe(true);
    if (g.pct) expect(g.pct.length === 11 && g.pct.every((v, i) => !i || v >= g.pct![i - 1]!), g.id).toBe(true);
    if (g.pct) expect(g.avg?.length, g.id).toBe(12);
    if (g.rate) expect(g.rate.length, g.id).toBe(4);
    if (g.basin) expect(g.basin.every((p) => p.length === 3), g.id).toBe(true);
  }
});

describe('the river lines', () => {
  const p = (x: number, y: number) => ({ x, y });
  it('turn the province’s grid into latitude and longitude', () => {
    expect(fromAlbers(1_000_000, 0)).toEqual([-126, expect.closeTo(45, 6)]);
    // Victoria's legislature, by the EPSG:3005 formulas.
    const [lon, lat] = fromAlbers(1_194_000, 381_600);
    expect(lon).toBeCloseTo(-123.37, 1);
    expect(lat).toBeCloseTo(48.42, 1);
  });
  it('stay broken where a lake lies between two pieces, and join where they touch', () => {
    const a = [p(0, 0), p(1, 0)], b = [p(1, 0), p(2, 0)], c = [p(5, 0), p(6, 0)];
    const joined = joinPieces([[500, 600, 95, c], [0, 100, 100, a], [100, 200, 98, b]]);
    expect(joined.map((j: { points: unknown[] }) => j.points.length)).toEqual([3, 2]);
  });
  it('lose only points that change nothing much', () => {
    expect(simplify([p(0, 0), p(5, 0.4), p(10, 0), p(10, 9)], 1)).toEqual([p(0, 0), p(10, 0), p(10, 9)]);
  });
  it('are cut at a tile’s sides, in as many parts as they come back', () => {
    expect(clip([p(-5, 5), p(5, 5), p(5, 15), p(8, 15), p(8, 5)], 0, 10)).toEqual([[p(0, 5), p(5, 5), p(5, 10)], [p(8, 10), p(8, 5)]]);
  });
});
