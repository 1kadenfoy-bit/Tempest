// Area: weather
import { describe, expect, it } from 'vitest';
import { FACTORS } from './budget';
import { mapSlice, snowMap, type SnowMapJob } from './map';
import { barHolding, changeOver, depthOf, lastAt, snowAtHeights, wholeParts } from './place';
import type { PointSeries } from '../vocabulary';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 25, 0), n = 48;
const same = (v: number) => Array.from({ length: n }, () => v);
/** A storm for the first day (1 mm an hour), then dry: −3 °C at 1,000 m. */
const storm = { model: 'gem_hrdps_continental', lat: 49.4, lon: -123, times: Array.from({ length: n }, (_, i) => new Date(T0 + i * H)), stepHours: 1, run: new Date(T0),
  values: { precipitation: same(1).map((v, i) => (i < 24 ? v : 0)), temperature_2m: same(-3), relative_humidity_2m: same(90) } } as unknown as PointSeries;
const known = { depth: 1, at: new Date(T0 + 12 * H) };

describe('the snow at a place through time', () => {
  const [s, none] = snowAtHeights(storm, [1000, 1000], [known, null], { ground: 1000 });
  it('passes through the known depth, grows in the storm and settles after it', () => {
    expect(depthOf(s!, known.at.getTime())!).toBeCloseTo(1, 2);
    expect(depthOf(s!, T0)!).toBeLessThan(1);
    const grew = changeOver(s!, T0, T0 + 23 * H)!, after = changeOver(s!, T0 + 24 * H, T0 + 47 * H)!;
    expect(grew.by.snow).toBeGreaterThan(0.15);
    expect(after.by.snow).toBe(0);
    expect(after.to).toBeLessThan(after.from);
  });
  it('gives nothing where nothing is known, or outside the hours', () => {
    expect(none).toBeNull();
    expect(changeOver(null, 0, 1)).toBeNull();
    expect(depthOf(s!, T0 - H)).toBeNull();
    expect(depthOf(s!, T0 + 100 * H)).toBeNull();
    expect(changeOver(s!, T0 + 60 * H, T0 + 72 * H)).toBeNull();
  });
  it('rounds to whole centimetres that still add up', () => {
    for (let a = 0; a < 40; a += 3) {
      const w = wholeParts(changeOver(s!, T0 + a * H, T0 + (a + 6) * H)!);
      expect(w.from + FACTORS.reduce((t, f) => t + w.by[f], 0)).toBe(w.to);
      expect(Number.isInteger(w.from) && FACTORS.every((f) => Number.isInteger(w.by[f]))).toBe(true);
    }
  });
  it('finds the step at or before a time, and the bar that holds one', () => {
    expect([lastAt(storm.times, T0 - 1), lastAt(storm.times, T0), lastAt(storm.times, T0 + 1.5 * H), lastAt(storm.times, T0 + 99 * H)]).toEqual([-1, 0, 1, 47]);
    expect(barHolding(T0 + 13 * H, T0, 12)).toEqual([T0 + 12 * H, T0 + 24 * H]);
    expect(barHolding(T0 - H, T0, 6)).toEqual([T0 - 6 * H, T0]);
  });
});

describe('the map', () => {
  const job: SnowMapJob = {
    lats: [49.4], lons: [-123], series: [storm], sky: [undefined], ground: [1000], bbox: [-123.01, 49.39, -122.99, 49.41], nx: 2, ny: 2,
    heights: Float32Array.of(1000, 1000, 1400, 0), east: new Float32Array(4), north: new Float32Array(4), known: Float32Array.of(1, 0.2, 2, NaN), at: known.at,
  };
  const map = snowMap(job);
  it('works out every square as the pin is worked out', () => {
    const { depth, change } = mapSlice(map, T0 + 23 * H, T0, T0 + 23 * H);
    const pin = snowAtHeights(storm, [1000], [known], { ground: 1000 })[0]!;
    expect(depth[0]! / 100).toBeCloseTo(depthOf(pin, T0 + 23 * H)!, 2);
    const c = changeOver(pin, T0, T0 + 23 * H)!;
    expect(change[0]! / 100).toBeCloseTo(c.to - c.from, 2);
    expect(depth[2]).toBeGreaterThan(depth[0]!);
  });
  it('leaves the sea empty', () => {
    const { depth, change } = mapSlice(map, T0 + 10 * H, T0, T0 + 10 * H);
    expect([depth[3], change[3]]).toEqual([NaN, NaN]);
  });
});
