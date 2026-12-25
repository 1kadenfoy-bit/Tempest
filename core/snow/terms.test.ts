// Area: weather
import { describe, expect, it } from 'vitest';
import type { PointSeries } from '../vocabulary';
import { T, TERMS } from './budget';
import { freshDensity, liftingWind, openness, stepHours, sunLean, sunlight, termsAt } from './terms';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 25, 12);
const LEVELS = [1000, 925, 850, 700];
/** A model's hours at Mount Seymour: `t0` at sea level, 6.5 °C colder each 1,000 m, everything damp. */
function series(t0: number, mm: number, wind = 10, step = 1, n = 6): PointSeries {
  const same = (v: number) => Array.from({ length: n }, () => v), values: Record<string, number[]> = { precipitation: same(mm), temperature_2m: same(t0 - 2), relative_humidity_2m: same(95), wind_speed_10m: same(wind / 2), wind_direction_10m: same(270) };
  LEVELS.forEach((l, k) => {
    const z = [100, 760, 1450, 3000][k]!;
    values[`temperature_${l}hPa`] = same(t0 - 0.0065 * z); values[`relative_humidity_${l}hPa`] = same(95); values[`geopotential_height_${l}hPa`] = same(z);
    values[`wind_speed_${l}hPa`] = same(wind); values[`wind_direction_${l}hPa`] = same(270);
  });
  return { model: 'gem_hrdps_continental', lat: 49.39, lon: -122.95, times: Array.from({ length: n }, (_, i) => new Date(T0 + i * step * H)), stepHours: step, run: new Date(T0), values } as unknown as PointSeries;
}
const place = { ground: 600, bands: { valleyTop: 800, alpineBottom: 1600 } };
const at = (t: Float32Array, k: keyof typeof T, i = 0) => t[i * TERMS + T[k]]!;

describe('what an hour of weather does to snow', () => {
  it('snows up high and rains down low in the same storm', () => {
    const [low, high] = termsAt(series(6, 2), [100, 2000], place, undefined) as [Float32Array, Float32Array];
    expect(at(low, 'snow')).toBeLessThan(0.05);
    expect(at(low, 'rain')).toBeGreaterThan(1.9);
    expect(at(high, 'snow')).toBeGreaterThan(1.9);
    expect(at(high, 'rain')).toBeLessThan(0.05);
    expect(at(low, 'warm')).toBeGreaterThan(0);
    expect(at(high, 'warm')).toBe(0);
  });
  it('shares the amount of a longer step over its hours', () => {
    const s = series(-2, 6, 10, 3);
    expect([...stepHours(s)]).toEqual([3, 3, 3, 3, 3, 3]);
    expect(at(termsAt(s, [1500], place, undefined)[0]!, 'snow')).toBeCloseTo(2, 1);
  });
  it('carries snow only in a strong wind above the trees, the way it blows', () => {
    expect(at(termsAt(series(-5, 0, 20), [2000], place, undefined)[0]!, 'driftE')).toBe(0);
    const [woods, open] = termsAt(series(-5, 0, 70), [900, 2000], place, undefined) as [Float32Array, Float32Array];
    expect(at(woods, 'driftE')).toBe(0);
    expect(at(open, 'driftE')).toBeGreaterThan(1);
    expect(Math.abs(at(open, 'driftN'))).toBeLessThan(0.01 * at(open, 'driftE'));
  });
  it('knows cold snow is lighter and moves more easily than damp snow', () => {
    expect(freshDensity(-15)).toBeCloseTo(68, 0);
    expect(freshDensity(0)).toBeCloseTo(119, 0);
    expect(liftingWind(-5)).toBeLessThan(liftingWind(1));
    expect([openness(500, place.bands), openness(1700, place.bands)]).toEqual([0, 1]);
  });
  it('takes the forecast’s sunshine, and half a clear sky where there is none', () => {
    const s = series(0, 0, 10, 1, 24), sun = sunlight(s, { times: [s.times[8]!], shortwave: [77] });
    expect(sun[8]).toBe(77);
    expect(Math.max(...sun)).toBeLessThan(200);
    // 1 AM in Vancouver.
    expect(sun[21]).toBe(0);
    // At noon the sun stands in the south: a slope falling southward faces it.
    expect(sunLean([new Date('2026-12-25T20:30:00Z')], 49.4, -123).sunN[0]).toBeLessThan(-1);
  });
  it('leaves hours without weather alone', () => {
    const s = series(0, 1);
    for (const v of Object.values(s.values)) (v as number[])[2] = NaN;
    const t = termsAt(s, [1500], place, undefined)[0]!;
    expect([at(t, 'snow', 2), at(t, 'warm', 2), at(t, 'air', 2)]).toEqual([0, 0, 0]);
    expect(t.some(Number.isNaN)).toBe(false);
  });
});
