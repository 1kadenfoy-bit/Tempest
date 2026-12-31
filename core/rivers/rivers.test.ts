// Area: weather
import { flowEstimate, type Joined } from './flow';
import { describe, expect, it } from 'vitest';
import { changeColour, inkOn, placeColour } from './colours';
import { changeAt, HOUR, joinLine, levelAtFlow, levelFromFlow, lineAt, placeOf, placeWord, type FlowForecast, type RiverGauge } from './gauges';
import { changesAt, companions, placesAt, reachValue } from './network';
import { runAt, stepAt } from './runs';

const pct = [1, 5, 10, 20, 40, 80, 160, 320, 500, 800, 1200];
const gauge = (id: string, lat: number, more: Partial<RiverGauge> = {}, known = true): RiverGauge => ({ id, name: id, spot: '', lat, lon: -123, area: 1000, ...(known ? { pct } : {}), ...more } as RiverGauge);
// Flow = e² (h - 0.5)², so 0.5 m is no water.
const rate = [2, 2, 0.5, 1] as [number, number, number, number], flowAt = (h: number) => Math.exp(2) * (h - 0.5) ** 2;
const FROM = 495_000;
const forecast = (q: number[], from = FROM): FlowForecast => ({ issued: FROM * HOUR, from, step: 3, q, lo: q.map((v) => v * 0.8), hi: q.map((v) => v * 1.5) });

describe('a gauge’s own line', () => {
  it('goes on from the last reading: the forecast is raised to meet it, less so days ahead', () => {
    const g = gauge('a', 50, { rate, fc: 1 }), h = 3, q = flowAt(h);
    const line = joinLine(g, FROM, { from: FROM, level: [h, h, h, h], flow: [q, q, q, q] }, forecast(new Array<number>(81).fill(q / 2)));
    expect(line.read).toBe(FROM + 3);
    expect(line.end).toBe(FROM + 240);
    expect(lineAt(line, 'flow', (FROM + 4) * HOUR)).toBeCloseTo(q, 0);
    // Ten days on, the correction has faded to 1/e: q/2 × 2^0.37.
    expect(lineAt(line, 'flow', (FROM + 240) * HOUR) / q).toBeCloseTo(0.5 * 2 ** Math.exp(-237 / 240), 2);
    expect(lineAt(line, 'level', (FROM + 4) * HOUR)).toBeCloseTo(h, 1);
    expect(lineAt(line, 'lo', (FROM + 30) * HOUR)).toBeLessThan(lineAt(line, 'flow', (FROM + 30) * HOUR));
    expect(lineAt(line, 'hi', (FROM + 30) * HOUR)).toBeGreaterThan(lineAt(line, 'flow', (FROM + 30) * HOUR));
  });
  it('keeps what was measured, bridges short gaps, and leaves long ones empty', () => {
    const line = joinLine(gauge('a', 50), FROM, { from: FROM - 1, level: [], flow: [99, 10, null, 14, null, null, null, null, 20] }, null);
    expect([0, 1, 2].map((i) => lineAt(line, 'flow', (FROM + i) * HOUR))).toEqual([10, 12, 14]);
    expect(lineAt(line, 'flow', (FROM + 4) * HOUR)).toBeNaN();
    expect(lineAt(line, 'flow', (FROM + 7) * HOUR)).toBe(20);
    expect(lineAt(line, 'flow', (FROM + 8) * HOUR)).toBe(20);
    expect(lineAt(line, 'flow', (FROM + 9) * HOUR)).toBeNaN();
    expect(line.issued).toBeNull();
  });
  it('the last reading stands for now while it is a few hours old, and no longer', () => {
    const late = (hours: number) => joinLine(gauge('a', 50), FROM, { from: FROM, level: [2, ...new Array<null>(hours).fill(null)], flow: [30, ...new Array<null>(hours).fill(null)] }, null);
    expect(lineAt(late(3), 'level', (FROM + 3) * HOUR)).toBe(2);
    expect(late(3).read).toBe(FROM);
    expect(lineAt(late(12), 'flow', (FROM + 12) * HOUR)).toBeNaN();
  });
  it('gives the level of a flow, and the change over a day', () => {
    const g = gauge('a', 50, { rate });
    expect(levelFromFlow(rate, flowAt(2))).toBeCloseTo(2, 6);
    // The gauge reads 10 cm above its fit, so other flows are read 10 cm above it too.
    const line = joinLine(g, FROM, { from: FROM, level: [3.1], flow: [flowAt(3)] }, null);
    expect(levelAtFlow(g, line, flowAt(2))).toBeCloseTo(2.1, 4);
    const rising = joinLine(g, FROM, { from: FROM, level: [], flow: Array.from({ length: 25 }, (_, i) => 100 + i * 2) }, null);
    expect(changeAt(rising, FROM * HOUR)).toBeCloseTo(48, 5);
    expect(changeAt(rising, (FROM + 1) * HOUR)).toBeNaN();
  });
  it('knows where a flow stands in the river’s own record', () => {
    expect(placeOf(pct, 0)).toBe(0);
    expect(placeOf(pct, 30)).toBeCloseTo(3.5);
    expect(placeOf(pct, 9999)).toBe(10);
    expect([1, 2.5, 4, 5.5, 7, 9].map(placeWord)).toEqual(['Very low', 'Low', 'Usual', 'High', 'Very high', 'Near record']);
  });
});

describe('rivers without a gauge', () => {
  const gauges = [gauge('fc', 50, { fc: 1 }), gauge('plain', 50.1), gauge('new', 50.2, {}, false), gauge('far', 58, { fc: 1 })];
  const hours = 25, steady = (v: number) => ({ from: FROM, level: [], flow: new Array<number>(hours).fill(v) });
  const lines = [joinLine(gauges[0]!, FROM, steady(40), forecast([40, ...new Array<number>(80).fill(80)], FROM + 24)), joinLine(gauges[1]!, FROM, steady(20), null), joinLine(gauges[2]!, FROM, steady(5), null), joinLine(gauges[3]!, FROM, steady(40), forecast(new Array<number>(81).fill(40), FROM + 24))];
  it('a forecast says nothing of another province’s rivers', () => {
    expect(companions([gauge('bc', 50, { fc: 1, prov: 'BC' }), gauge('bc2', 50.1, { prov: 'BC' }), gauge('ab', 50.1, { prov: 'AB' })])).toEqual([[], [0], []]);
  });
  it('a gauge without a forecast moves as its nearest neighbours with one do', () => {
    const near = companions(gauges);
    expect(near).toEqual([[3], [0, 3], [], [0]]);
    const now = placesAt(gauges, lines, near, (FROM + 24) * HOUR), later = placesAt(gauges, lines, near, (FROM + 30) * HOUR);
    expect(now[1]).toBeCloseTo(3);
    expect(later[0]! - now[0]!).toBeGreaterThan(0.9);
    expect(later[1]! - now[1]!).toBeCloseTo((later[0]! - now[0]! + later[3]! - now[3]!) / 2);
    expect(later[2]).toBeNaN();
    const change = changesAt(gauges, lines, near, (FROM + 24) * HOUR);
    expect(change[1]).toBeCloseTo((change[0]! + change[3]!) / 2);
  });
  it('a piece of river takes its gauges by their shares, passing over the silent ones', () => {
    const reach = { area: 100, gauges: [{ index: 0, share: 600 }, { index: 1, share: 200 }, { index: 2, share: 200 }] };
    expect(reachValue(reach, [4, 8, NaN])).toBeCloseTo(5);
    expect(reachValue(reach, [NaN, NaN, NaN])).toBeNaN();
  });
});

describe('rapids', () => {
  it('belong to their own river: by its gauge, or by place and size', () => {
    expect(runAt({ gauge: '08GA022', lat: 49.8, lon: -123.2, area: 0 })?.name).toBe('Elaho and Squamish');
    expect(runAt({ lat: 50.37, lon: -121.4, area: 50_000 })?.name).toMatch(/^Thompson/);
    // A creek beside the Thompson, and a gauge elsewhere.
    expect(runAt({ lat: 50.37, lon: -121.4, area: 80 })).toBeNull();
    expect(runAt({ gauge: '08MF005', lat: 49.08, lon: -121.75, area: 5000 })).toBeNull();
  });
  it('a class starts at its flow', () => expect([59, 60, 299, 300].map((q) => stepAt([60, 150, 300], q))).toEqual([0, 1, 2, 3]));
});

describe('colours', () => {
  it('run from sand to magenta, and orange to blue for change, with words that can be read', () => {
    expect(placeColour(-5)).toBe(placeColour(0));
    expect(placeColour(50)).toBe(placeColour(10));
    expect(placeColour(2)).not.toBe(placeColour(8));
    expect(changeColour(-40)).not.toBe(changeColour(100));
    expect([inkOn('place', 2), inkOn('place', 8)]).toEqual(['dark', 'light']);
  });
});

describe('the flow where no gauge stands (Kaden, Dec 27 2026: "if one of the forks also has a gauge you should be able to deduce the other one")', () => {
  // 0 is below the fork, 1 on one branch, 2 above on the other, 3 a river nearby.
  const usual = [100, 60, 30, 50].map((mean) => ({ mean })), near = [{ index: 3, share: 1000 }];
  const at = (mean: number, joined: Partial<Joined>, flows: number[]) => flowEstimate({ mean, below: null, above: [], beside: [], ...joined }, near, usual, flows);
  const below = { index: 0, km: 5 };
  it('a branch without a gauge carries what the gauge below has over the other branch', () => {
    const e = at(39, { below, beside: [1] }, [200, 50, NaN, NaN])!;
    expect(e.way).toBe('fork');
    expect(e.flow).toBeGreaterThan(125);
    expect(e.flow).toBeLessThan(155);
  });
  it('between two gauges it lies between them', () => {
    const e = at(80, { below, above: [{ index: 1, km: 8 }] }, [220, 100, NaN, NaN])!;
    expect(e.way).toBe('between');
    expect(e.flow).toBeGreaterThan(140);
    expect(e.flow).toBeLessThan(180);
  });
  it('right at a gauge it is the gauge’s own flow', () => expect(at(100, { below: { index: 0, km: 0 } }, [220, NaN, NaN, NaN])!.flow).toBeCloseTo(220, 0));
  it('gets less sure the more the river differs from the one at the gauge', () => {
    const wide = (mean: number) => { const e = at(mean, { below }, [200, NaN, NaN, NaN])!; return e.hi / e.lo; };
    expect(wide(50)).toBeGreaterThan(wide(90));
    expect(wide(10)).toBeGreaterThan(wide(50));
  });
  it('is least sure from rivers nearby alone, and nothing without any reading', () => {
    const e = at(100, {}, [NaN, NaN, NaN, 25])!;
    expect(e).toMatchObject({ way: 'nearby' });
    expect(e.flow).toBeCloseTo(50, 5);
    expect(e.hi / e.flow).toBeGreaterThan(2.5);
    expect(at(100, { below }, [NaN, NaN, NaN, NaN])).toBeNull();
  });
  it('a gauge below that reads less than the branches above does not give a flow below zero', () => expect(at(39, { below, beside: [1] }, [40, 70, NaN, NaN])!.flow).toBeGreaterThan(0));
});
