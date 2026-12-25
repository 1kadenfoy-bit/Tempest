// Area: weather
import { describe, expect, it } from 'vitest';
import { FACTORS, FLAT, lyingDensity, runSnow, snowDay, T, TERMS, type Factor, type Run, type Slope } from './budget';

const DAY = -7; // Dec 25
/** `n` hours alike, cold and still unless told otherwise. */
function hours(n: number, more: Partial<Record<keyof typeof T, number>> = {}) {
  const terms = new Float32Array(n * TERMS);
  for (let i = 0; i < n; i++) {
    terms[i * TERMS + T.density] = 100; terms[i * TERMS + T.soft] = 0.8;
    for (const [k, v] of Object.entries(more)) terms[i * TERMS + T[k as keyof typeof T]] = v;
  }
  return { terms, hours: new Float32Array(n).fill(1) };
}
function run(h: ReturnType<typeof hours>, known: number, at = -1, slope: Slope = FLAT) {
  const n = h.hours.length, out: Run = { depth: new Float32Array(n), by: FACTORS.map(() => new Float32Array(n)) };
  runSnow(h, slope, known, at, DAY, out);
  return { depth: out.depth, end: out.depth[n - 1]!, by: (f: Factor) => out.by![FACTORS.indexOf(f)]![n - 1]! };
}

describe('the snow on the ground, hour by hour', () => {
  it('every centimetre has a reason: the parts add up to the change', () => {
    const r = run(hours(24, { snow: 1, rain: 0.5, rainMelt: 0.02, warm: 0.1, sun: 0.5, air: 0.02, driftE: 30 }), 1, -1, { east: 0.3, north: 0 });
    expect(r.end - 1).toBeCloseTo(FACTORS.reduce((s, f) => s + r.by(f), 0), 4);
    expect(FACTORS.every((f) => r.by(f) !== 0)).toBe(true);
  });
  it('10 mm of snow at 100 kg/m³ is 10 cm as it falls, less once it settles', () => {
    const r = run(hours(10, { snow: 1 }), 0);
    expect(r.by('snow')).toBeCloseTo(0.1, 5);
    expect(r.by('settling')).toBeLessThan(0);
    expect(r.end).toBeGreaterThan(0.08);
    expect(r.end).toBeLessThan(0.1);
  });
  it('new snow loses about a tenth to a third in its first cold day, old snow hardly any', () => {
    const storm = hours(34); for (let i = 0; i < 10; i++) storm.terms[i * TERMS + T.snow] = 3;
    const r = run(storm, 0), lost = 1 - r.end / r.depth[9]!;
    expect(lost).toBeGreaterThan(0.08);
    expect(lost).toBeLessThan(0.35);
    expect(1 - run(hours(24), 1).end).toBeLessThan(0.03);
  });
  it('the wind takes from the side it blows up, and sets it down behind', () => {
    const wind = { snow: 1, driftE: 40 };
    const up = run(hours(12, wind), 1, -1, { east: 0.5, north: 0 }), behind = run(hours(12, wind), 1, -1, { east: -0.5, north: 0 });
    expect(up.by('wind')).toBeLessThan(-0.005);
    expect(behind.by('wind')).toBeGreaterThan(0.002);
    expect(run(hours(12, wind), 1).by('wind')).toBeCloseTo(0, 9);
    // Old snow has bonded and stays.
    expect(run(hours(12, { driftE: 40 }), 1, -1, { east: 0.5, north: 0 }).by('wind')).toBe(0);
  });
  it('the sun takes more where the slope faces it', () => {
    const h = { ...hours(6, { sun: 5 }), sunE: new Float32Array(6), sunN: new Float32Array(6).fill(-1) };
    const south = run(h, 1, -1, { east: 0, north: 0.5 }), north = run(h, 1, -1, { east: 0, north: -0.5 });
    expect(south.by('warmth')).not.toBeCloseTo(north.by('warmth'), 3);
  });
  it('melts to nothing and no further', () => {
    const r = run(hours(48, { warm: 2 }), 0.1);
    expect(r.end).toBe(0);
    expect(Math.min(...r.depth)).toBe(0);
  });
  it('passes through the depth known in the middle', () => {
    for (const known of [0.05, 0.4, 2.5]) expect(run(hours(48, { snow: 0.4, warm: 0.05 }), known, 23).depth[23]!).toBeCloseTo(known, 1);
    // More fell than lies there: less of it is counted.
    expect(run(hours(48, { snow: 3 }), 0.05, 23).depth[23]!).toBeCloseTo(0.05, 1);
  });
  it('counts the winter from October on both halves of the Earth, and lying snow gets denser through it', () => {
    expect(snowDay(new Date('2026-12-25T00:00Z'), 50)).toBe(-7);
    expect(snowDay(new Date('2027-02-01T00:00Z'), 50)).toBe(31);
    expect(Math.abs(snowDay(new Date('2027-07-02T00:00Z'), -45))).toBeLessThan(3);
    expect(lyingDensity(100, 100)).toBeGreaterThan(lyingDensity(100, -60));
    expect(lyingDensity(200, 0)).toBeGreaterThan(lyingDensity(50, 0));
  });
});
