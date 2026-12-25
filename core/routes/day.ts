// One day of a trip (Routes): the weather at a height and hour of the walk,
// and what the day cards compare. Everything is read from the trip's one
// column of forecast, the one over its high point, at the walker's own height
// and time, at the forecast step that holds the time. No UI.
import { coverAtHeight, decksOf, overGround, type AirLevel } from '../clouds/clouds';
import { dewPoint } from '../temperature/feels-like';
import { feelsValue } from '../temperature/feels/models';
import { moistProfileAt } from '../temperature/profile';
import type { PointSeries } from '../vocabulary';
import type { Sample } from './route';
import { fallAt, stepAt, tempAt, windAt } from './weather';

const HOUR = 3_600_000;

/** A walk at a set time: its samples, the hours from the start to each, and when it starts. */
export interface Walk { samples: readonly Sample[]; hours: readonly number[]; start: Date }

export const timeAt = (w: Walk, i: number): Date => new Date(w.start.getTime() + w.hours[i]! * HOUR);
export const backAt = (w: Walk): Date => timeAt(w, w.hours.length - 1);

/** The sample the walker has reached at a time: the first before the start, the last once back. */
export function sampleAt(w: Walk, t: Date): number {
  const h = (t.getTime() - w.start.getTime()) / HOUR;
  let lo = 0, hi = w.hours.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (w.hours[mid]! < h) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The first sample at the trip's highest ground. */
export const highPoint = (s: readonly Sample[]): number => s.reduce((b, x, i) => (x.e > s[b]!.e ? i : b), 0);

export interface AtPoint {
  temp: number;
  /** Wind chill or humidex from the air and wind at this height (Environment Canada's). */
  feels: number;
  wind: number;
  gust: number;
  /** Where the wind comes from, degrees. */
  dir: number;
  /** Cloud covers at least half the sky at this height; null where the forecast has no humidity by height. */
  inCloud: boolean | null;
  /** The base of the lowest cloud over this height (m); null for none up to where the forecast's heights end, or not known. */
  cloudBase: number | null;
}

/** The air clouds form in, by height, at a step, over the forecast model's own `ground`; null where the forecast has no humidity by height. */
export function cloudColumn(s: PointSeries, i: number, ground: number | null): AirLevel[] | null {
  const p = moistProfileAt(s.values, i);
  return p ? overGround(Array.from(p.gh, (z, k) => ({ z, t: p.temp[k]!, rh: p.rh[k]! })), ground, s.values.relative_humidity_2m?.[i]) : null;
}

/** The weather at height `z` and time `t`; `ground` is the forecast model's own ground there. Null outside the forecast. */
export function weatherThere(s: PointSeries, z: number, t: Date, ground: number): AtPoint | null {
  const i = stepAt(s, t);
  if (i < 0) return null;
  const temp = tempAt(s, i, z);
  if (!Number.isFinite(temp)) return null;
  const w = windAt(s, i, z, ground);
  const t2 = s.values.temperature_2m?.[i] ?? NaN, rh = s.values.relative_humidity_2m?.[i] ?? NaN;
  const dew = Number.isFinite(t2) && Number.isFinite(rh) ? dewPoint(t2, rh) : -99;
  const col = cloudColumn(s, i, ground);
  return {
    temp, wind: w.speed, gust: w.gust, dir: w.dir,
    feels: feelsValue('simple', { t: temp, wind: w.speed, rh: Number.isFinite(rh) ? rh : 50, tr: null, dew }),
    inCloud: col ? coverAtHeight(col, z) >= 0.5 : null,
    cloudBase: col ? decksOf(col, z).find((d) => d.cover >= 0.5)?.base ?? null : null,
  };
}

/** Snow (cm) and rain (mm) falling at height `z` in the steps that end after `from`, up to `to`. NaN where the forecast does not reach. */
export function fallsBetween(s: PointSeries, z: number, from: Date, to: Date): { snowCm: number; rainMm: number } {
  let snowCm = 0, rainMm = 0, seen = false;
  s.times.forEach((x, i) => {
    if (x <= from || x > to) return;
    const f = fallAt(s, i, z);
    if (!Number.isFinite(f.mm)) return;
    seen = true;
    snowCm += f.snowCm;
    rainMm += f.rainMm;
  });
  return seen ? { snowCm, rainMm } : { snowCm: NaN, rainMm: NaN };
}

export interface TripDay {
  /** When the walker stands on the high point. */
  top: Date;
  at: AtPoint;
  /** New snow on the high point: what falls there in the 24 hours up to then (cm). */
  newSnowCm: number;
  /** Rain on the walk, from start to back, each hour at the height the walker is then (mm). */
  rainMm: number;
  /** The strongest gust on the walk, and when. */
  gust: { kmh: number; t: Date } | null;
}

/** The hours of a walk, one after another: the sample the walker is at in the middle of each. */
function eachHour(w: Walk): { i: number; from: Date; to: Date }[] {
  const out: { i: number; from: Date; to: Date }[] = [];
  const end = backAt(w).getTime();
  for (let t = w.start.getTime(); t < end; t += HOUR) {
    const to = Math.min(end, t + HOUR);
    out.push({ i: sampleAt(w, new Date((t + to) / 2)), from: new Date(t), to: new Date(to) });
  }
  return out;
}

/** What a day card shows for a walk; null when the forecast does not reach its high point. */
export function tripDay(s: PointSeries, w: Walk, ground: number): TripDay | null {
  const hi = highPoint(w.samples), z = w.samples[hi]!.e, top = timeAt(w, hi);
  const at = weatherThere(s, z, top, ground);
  if (!at) return null;
  let rainMm = 0, gust: TripDay['gust'] = null;
  for (const h of eachHour(w)) {
    const here = w.samples[h.i]!.e;
    const mid = new Date((h.from.getTime() + h.to.getTime()) / 2);
    const i = stepAt(s, mid);
    if (i < 0) continue;
    const f = fallAt(s, i, here);
    // A forecast step can be longer than an hour: this hour's share of it.
    if (Number.isFinite(f.rainMm)) rainMm += (f.rainMm * (h.to.getTime() - h.from.getTime())) / HOUR / Math.max(1, stepLength(s, i));
    const g = windAt(s, i, here, ground).gust;
    if (Number.isFinite(g) && g > (gust?.kmh ?? -1)) gust = { kmh: g, t: mid };
  }
  return { top, at, newSnowCm: fallsBetween(s, z, new Date(top.getTime() - 24 * HOUR), top).snowCm, rainMm, gust };
}

/** Hours a step of the series stands for (its models differ: 1, 3 or 6). */
function stepLength(s: PointSeries, i: number): number {
  const a = s.times[i - 1], b = s.times[i];
  return a && b ? (b.getTime() - a.getTime()) / HOUR : s.stepHours;
}

/** A grade in percent as degrees. */
export const degreesOf = (gradePercent: number): number => (Math.atan(gradePercent / 100) * 180) / Math.PI;

/** What is left of the light when the walk ends, in hours: negative when it ends after dark; null where the light never goes. */
export const lightLeft = (w: Walk, lastLight: Date | null): number | null => (lastLight ? (lastLight.getTime() - backAt(w).getTime()) / HOUR : null);
