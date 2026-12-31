// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atHour, bcTime, flowNumber, parseClever, parseDaily, parseNws, usHour } from './forecast.mjs';
import { join, joinedAt, landAbove } from './net.mjs';
import { gaugesOn, reachesUnder, reachNet, wideAt } from './reach-net.mjs';
import { averages, classOf, clip, cutUp, fitRating, fromAlbers, isLake, joinPieces, landOf, monthsOf, nameOf, nameOfUs, outside, rapidsOf, record, simplify } from './lib.mjs';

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

/** Gauges in Ontario and Quebec with daily flows but no three whole years of any month: the Survey has no monthly means to average. */
const NO_AVERAGE = new Set(['02LA029', '03OB009', '03OE013']);
it('the file that comes with the app holds what the layer reads', () => {
  const { gauges } = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')) as { gauges: { id: string; prov: string; lat: number; lon: number; pct?: number[]; avg?: (number[] | null)[]; rate?: number[]; basin?: number[][] }[] };
  expect(gauges.length).toBeGreaterThan(2500);
  // All of Canada since Dec 31, 2026 (Kaden, Dec 27: "Find all the data for all of Canada").
  expect(new Set(gauges.map((g) => g.prov)).size).toBe(13);
  expect(new Set(gauges.map((g) => g.id)).size).toBe(gauges.length);
  for (const g of gauges) {
    expect(g.prov === 'BC' ? g.lat > 48 && g.lat < 60.1 && g.lon > -139.1 && g.lon < -114 : g.lat > 41.6 && g.lat < 83 && g.lon > -141.1 && g.lon < -52.5, g.id).toBe(true);
    if (g.pct) expect(g.pct.length === 11 && g.pct.every((v, i) => !i || v >= g.pct![i - 1]!), g.id).toBe(true);
    if (g.pct && !NO_AVERAGE.has(g.id)) expect(g.avg?.length, g.id).toBe(12);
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

describe('the lines outside BC', () => {
  const p = (x: number, y: number) => ({ x, y }), lake = [[p(100, -50), p(200, -50), p(200, 50), p(100, 50)]];
  it('stop at a lake’s shore and go on where the river leaves it', () => {
    expect(outside([p(0, 0), p(300, 0)], [lake])).toEqual([[p(0, 0), p(100, 0)], [p(200, 0), p(300, 0)]]);
    expect(outside([p(0, 90), p(300, 90)], [lake])).toEqual([[p(0, 90), p(300, 90)]]);
  });
  it('are cut into parts that each hear of their own land, end to end', () => {
    const at = (lon: number) => ({ lat: 0, lon }), parts = cutUp([at(0), at(0.05), at(0.1)], 4);
    expect(parts.length).toBe(3);
    expect(parts[1]![0]).toEqual(parts[0]!.at(-1));
    expect(parts.at(-1)!.at(-1)).toEqual(at(0.1));
    expect(cutUp([at(0), at(0.01)], 4)).toEqual([[at(0), at(0.01)]]);
  });
  it('take water with no name of its kind for a lake only where it is wide', () => {
    expect(isLake(lake, [[p(0, 0), p(300, 0)]])).toBe(true);
    expect(isLake([[p(0, -5), p(300, -5), p(300, 5), p(0, 5)]], [[p(0, 0), p(300, 0)]])).toBe(false);
  });
  it('are told the land they drain by the pieces beside them, but not by a larger river’s at the mouth', () => {
    const line = (name: string, lat: number, from: number, to: number) => ({ name, points: [{ lat, lon: from }, { lat, lon: to }] }) as { name: string; area?: number; points: { lat: number; lon: number }[] };
    const creek = [line('Creek', 50, -100, -100.05), line('Creek', 50, -100.05, -100.1), line('Creek', 50, -100.1, -100.12)];
    landOf(creek, [[1, 2, 40, 50.001, -100.02], [2, 3, 45, 50.001, -100.03], [3, 4, 50, 50.001, -100.07], [5, 6, 9000, 50.001, -100.09], [7, 8, 42, 50.001, -100.06], [9, 8, 43, 50.001, -100.055]]);
    expect(creek.map((l) => l.area)).toEqual([45, 50, 50]);
  });
  it('a Quebec gauge’s name reads as French is written', () => {
    expect(nameOf('LOUP (RIVIERE DU) A 0,6 KM EN AMONT DU PONT-ROUTE 185')).toEqual({ short: 'Rivière du Loup', spot: 'à 0,6 km en amont du pont-route 185' });
  });
});

describe('the survey’s lines as one river system', () => {
  // A river of three lines going up; a side stream comes in at the top of the first, and a dam's lake lies on the last.
  const line = (code: string, spot: string, from: number, points: number[][], more = {}) => ({ river: code, code, spot, from, to: from + 1000, springs: 20, points, main: 1, dam: false, ...more });
  const lines = [line('900', '900', 0, [[0, 0], [0, 1]]), line('900', '900-300000', 1000, [[0, 1], [0, 2]]), line('900', '900-600000', 2000, [[0, 2], [0, 3]], { dam: true }), line('900', '900-800000', 3000, [[0, 3], [0, 4]]), line('900-300000', '900-300000', 0, [[0, 1], [1, 1]])];
  const net = join(lines);
  it('knows what flows into what', () => {
    expect(net.down).toEqual([-1, 0, 1, 2, 0]);
    expect(net.ups[0]).toEqual([1, 4]);
  });
  it('adds up the land above, a side stream’s only below where it comes in', () => {
    expect(landAbove(lines, [['900|900', 1], ['900|900-300000', 10], ['900|900-600000', 100], ['900|900-800000', 1000], ['900-300000|900-300000', 5], ['900-300000|900-300000-500000', 7]])).toEqual([1123, 1110, 1100, 1000, 12]);
  });
  it('finds the gauges below, above and on the other branch, none past a dam', () => {
    const at = new Map([[0, 70], [4, 71], [3, 72]]);
    expect(joinedAt(net, lines, at, 1)).toEqual({ below: { gauge: 70, km: 1 }, above: [], beside: [71] });
    expect(joinedAt(net, lines, at, 3).below).toEqual({ gauge: 72, km: 0 });
    expect(joinedAt(net, lines, new Map([[0, 70]]), 3).below).toBeNull();
  });
});

describe('GEOGLOWS’s pieces as one river system, outside BC', () => {
  // Two branches meet and go on: 1 and 2 into 3, 3 into 4, about 7 km apart.
  const reaches = [[1, 3, 100, 45.06, -90], [2, 3, 400, 45.06, -90.1], [3, 4, 520, 45, -90.05], [4, 99, 560, 44.94, -90.05]], { net, lines } = reachNet(reaches);
  it('knows what flows into what, and about how far', () => {
    expect(net.down).toEqual([2, 2, 3, -1]);
    expect(net.ups[2]).toEqual([0, 1]);
    expect(lines[2]!.to).toBeGreaterThan(6600);
    expect(lines[2]!.to).toBeLessThan(9500);
  });
  it('puts a gauge on the piece that drains its land, not the nearest, and none far off', () => {
    const at = gaugesOn(reaches, [{ index: 7, lat: 45.055, lon: -90.02, area: 105 }, { index: 8, lat: 44.99, lon: -90.05, area: 530 }, { index: 9, lat: 45, lon: -90.05, area: 9000 }]);
    expect([...at]).toEqual([[2, 8], [0, 7]]);
    expect(joinedAt(net, lines, at, 1)).toMatchObject({ below: { gauge: 8 }, above: [], beside: [7] });
  });
  it('finds the piece under a line of the map', () => {
    const line = (area: number) => ({ area, points: [{ lat: 45.01, lon: -90.06 }, { lat: 45.05, lon: -90.08 }] });
    expect(reachesUnder(reaches, net, [line(420), line(5000), { points: [] }])).toEqual([1, -1, -1]);
    const guessed = { ...line(200), guess: true };
    reachesUnder(reaches, net, [guessed]);
    expect(guessed.area).toBe(400);
  });
  it('is less sure in the dry west', () => expect([wideAt(45, -80), wideAt(38, -110), wideAt(47, -122)]).toEqual([1, 1.7, 1]));
});

describe('the rapids of the US', () => {
  it('have their class as the international scale writes it, or none', () => {
    expect(['3', '4+', 'IV', '2-3', 'III-IV', 'class 5', '3;4', '10', 'fast', 'yes', '7'].map(classOf)).toEqual(['III', 'IV+', 'IV', 'II–III', 'III–IV', 'V', 'III–IV', undefined, undefined, undefined, undefined]);
  });
  it('told by both sources are one, with the name of one and the class of the other', () => {
    const rows = [[-112, 36, '', ''], [-112.0003, 36, '', ''], [-112.1, 36, 'Lava Falls', ''], [-112.101, 36, 'Lava falls', '5'], [-112.001, 36, 'Crystal', '4'], [-112.05, 36, '', '2']] as [number, number, string, string][];
    expect(rapidsOf(rows).map((r: { name?: string; cls?: string }) => [r.name, r.cls])).toEqual([['Crystal', 'IV'], ['Lava Falls', 'V'], [undefined, 'II']]);
  });
});

describe('the gauges of the US', () => {
  it('are named in full, where the Survey shortens each state its own way', () => {
    const says = (name: string) => { const n = nameOfUs(name); return `${n.short} | ${n.spot}`; };
    expect(says('MCELMO CREEK NEAR MCKENNEY, UT')).toBe('McElmo Creek | near McKenney');
    expect(says('MF SNOQUALMIE R NR TANNER, WA')).toBe('Middle Fork Snoqualmie River | near Tanner');
    expect(says('SALUDA RIVER BELOW LK MURRAY DAM NR COLUMBIA, SC')).toBe('Saluda River | below Lake Murray Dam near Columbia');
    expect(says('E BR NEVERSINK R NORTHEAST OF DENNING NY')).toContain('East Branch Neversink River');
    expect(says('GILA DRAIN NO. 1 NEAR YUMA, AZ')).toBe('Gila Drain No. 1 | near Yuma');
    expect(says('PECOS RIVER (KAISER CHANNEL) NEAR LAKEWOOD, NM')).toBe('Pecos River (Kaiser Channel) | near Lakewood');
    expect(says("Seco Ck at Rowe Rh nr D'Hanis, TX")).toContain('near D’Hanis');
  });
  it('have their monthly averages in m³/s, from the longest record, and none from two years', () => {
    expect(monthsOf([[1, 100, 40], [1, 900, 5], [2, 100, 2]], 0.3048 ** 3)!.avg.slice(0, 2)).toEqual([[2.83, 40], null]);
    expect(monthsOf(undefined)).toBeNull();
  });
  it('send feet and cubic feet, which come out as metres; no level is not zero', () => {
    const at = (id: string, value: string | null) => ({ properties: { monitoring_location_id: `USGS-${id}`, value } });
    expect(usHour([at('1', '10'), at('2', null), at('3', '')], 'level')).toEqual([['1', 3.05]]);
    expect(usHour([at('1', '1000'), at('2', '-999999')], 'flow')).toEqual([['1', 28.3]]);
  });
  it('have the Weather Service’s forecast in even steps, whichever column holds the flow', () => {
    const row = (h: number, stage: number, kcfs: number) => ({ validTime: new Date(1000 * H + h * H).toISOString(), primary: stage, secondary: kcfs });
    const f = parseNws({ issuedTime: new Date(999 * H).toISOString(), primaryUnits: 'ft', secondaryUnits: 'kcfs', data: [row(0, 3, 1), row(6, 4, 2), row(12, 5, 3)] })!;
    expect(f).toEqual({ issued: 999 * H, from: 1000, step: 6, q: [28.3, 56.6, 85] });
    expect(parseNws({ issuedTime: '', primaryUnits: 'ft', secondaryUnits: '', data: [row(0, 3, 1), row(6, 3, 1)] })).toBeNull();
  });
});

describe('the US river files', () => {
  const read = (file: string) => JSON.parse(readFileSync(`public/rivers/${file}`, 'utf8')) as { after?: number; gauges: { id: string; name: string; prov: string; pct?: number[]; basin?: number[][] }[] };
  it('follow Canada’s gauges, whose numbers the US lines count on from', () => {
    expect(read('gauges-us.json').after).toBe(read('gauges.json').gauges.length);
  });
  it('name every gauge once, with its record in order', () => {
    const { gauges } = read('gauges-us.json');
    expect(new Set(gauges.map((g) => g.id)).size).toBe(gauges.length);
    expect(gauges.filter((g) => !g.name || !/^[A-Z]{2}$/.test(g.prov))).toEqual([]);
    expect(gauges.filter((g) => g.pct?.some((v, i, all) => i > 0 && v < all[i - 1]!))).toEqual([]);
  });
});
