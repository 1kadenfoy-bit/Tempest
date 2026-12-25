// The snow at a place through time: the weather of the pin's series run over
// the depth known there (core/snow/budget.ts). The pin, the heights and slope
// directions of its charts and a route's points all come through here.
import type { PointSeries } from '../vocabulary';
import { bandsAt } from '../elevation/bands';
import { FACTORS, FLAT, runSnow, snowDay, type Factor, type Hours, type Run, type Slope } from './budget';
import { stepHours, sunLean, termsAt, type Sunshine } from './terms';

export interface SnowSeries {
  times: readonly Date[];
  /** Hours the first step covers: the depth before it is not known. */
  first: number;
  run: Run;
}

/** A depth (m) known at a time. */
export interface Known { depth: number; at: Date }

/** Index of the last time at or before t; −1 before the first. */
export function lastAt(times: readonly Date[], t: number): number {
  let lo = 0, hi = times.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m]!.getTime() <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}

/** The snow at several heights at one place, each from the depth known there (null: none known, so none given). */
export function snowAtHeights(s: PointSeries, heights: readonly number[], known: readonly (Known | null)[], opts: { ground: number | null; slope?: Slope; slopes?: readonly Slope[]; sky?: Sunshine | undefined }): (SnowSeries | null)[] {
  if (!s.times.length) return heights.map(() => null);
  const n = s.times.length, hours = stepHours(s), lean = sunLean(s.times, s.lat, s.lon);
  const terms = termsAt(s, heights, { ground: opts.ground ?? heights[0]!, bands: bandsAt(s.lat, s.lon) }, opts.sky);
  return heights.map((_, k) => {
    const had = known[k];
    if (!had) return null;
    const h: Hours = { terms: terms[k]!, hours, ...lean };
    const run: Run = { depth: new Float32Array(n), by: FACTORS.map(() => new Float32Array(n)) };
    runSnow(h, opts.slopes?.[k] ?? opts.slope ?? FLAT, had.depth, lastAt(s.times, had.at.getTime()), snowDay(had.at, s.lat), run);
    return { times: s.times, first: hours[0]!, run };
  });
}

/** Depth (m) at a time: the model step at or before it; null outside the hours. */
export function depthOf(s: SnowSeries | null, t: number): number | null {
  if (!s) return null;
  const i = lastAt(s.times, t), end = s.times.at(-1)!.getTime();
  return i < 0 || t > end + 6 * 3_600_000 ? null : s.run.depth[i]!;
}

/** What changed the depth between two times (m each), and in all; null where the hours do not cover any of it. */
export interface Change { from: number; to: number; by: Record<Factor, number>; start: Date; end: Date }
export function changeOver(s: SnowSeries | null, from: number, to: number): Change | null {
  if (!s) return null;
  const a = Math.max(0, lastAt(s.times, from)), b = lastAt(s.times, to);
  if (b <= a) return null;
  const by = Object.fromEntries(FACTORS.map((f, k) => [f, s.run.by![k]![b]! - s.run.by![k]![a]!])) as Record<Factor, number>;
  return { from: s.run.depth[a]!, to: s.run.depth[b]!, by, start: s.times[a]!, end: s.times[b]! };
}

/** In cm, rounded to whole units that add up (`unit`: cm in the unit shown), the largest part taking what rounding left over. */
export function wholeParts(c: Change, unit = 1): { from: number; to: number; by: Record<Factor, number> } {
  const whole = (m: number) => Math.round((m * 100) / unit) * unit;
  const from = whole(c.from), to = whole(c.to);
  const by = Object.fromEntries(FACTORS.map((f) => [f, whole(c.by[f])])) as Record<Factor, number>;
  const left = to - from - FACTORS.reduce((s, f) => s + by[f], 0);
  if (left) { const most = FACTORS.reduce((a, f) => (Math.abs(c.by[f]) > Math.abs(c.by[a]) ? f : a)); by[most] += left; }
  return { from, to, by };
}

/** The bar of `hours` that holds t, on the place's own midnights (as the card's bars start): start and end. `day`: the midnight before t. */
export function barHolding(t: number, day: number, hours: number): [number, number] {
  const size = hours * 3_600_000, a = day + Math.floor((t - day) / size) * size;
  return [a, a + size];
}
