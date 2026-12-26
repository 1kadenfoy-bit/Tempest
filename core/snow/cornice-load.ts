// How much snow the wind has carried over an edge in the ground
// (core/snow/cornice.ts), and so whether a cornice likely hangs there. What
// the wind can carry each hour is the Snow layer's own (core/snow/terms.ts:
// Tabler's formula, above the wind that lifts snow); it counts only while
// snow that fell lately lies there to be lifted.
//
// An estimate of ours: the two marks below are chosen, not measured, and it
// says "likely", never how big.
import { PROFILE_LEVELS, type PointSeries } from '../vocabulary';
import { bandsAt } from '../elevation/bands';
import { terrainWind, toUV, windProfileAt } from '../wind/wind';
import { T, TERMS } from './budget';
import { lastAt } from './place';
import { stepHours, termsAt } from './terms';

/** Days of wind that count towards a cornice hanging there: it stays long after the storm. */
export const LOOK_BACK_DAYS = 30;
/** Hours of wind that count as growing now. */
export const GROWING_HOURS = 24;
/** Snow carried straight over the edge, kg past each metre of it: over the look back, and lately. 36 km/h carries about 100 kg in an hour, 60 km/h about 680. A lip of 2 by 3 m holds about 2,500, and only part of what goes by stays on it. */
export const LIKELY_KG = 5000, GROWING_KG = 1000;
/** The snow lies at least this deep (cm). */
export const DEEP_ENOUGH = 60;
/** Snow can be lifted for this long after it fell (hours), once this much has fallen (mm of water). */
const LOOSE_HOURS = 72, LOOSE_MM = 3;
const WAYS = 16;
const HOUR = 3_600_000;

export interface WindLoad {
  series: PointSeries;
  ground: number;
  times: readonly Date[];
  heights: readonly number[];
  /** Added up from the first hour: sums[height][way * times + time], kg past a metre facing that way. */
  sums: Float32Array[];
}

/** The snow the wind carries towards each of sixteen directions, hour by hour, at several heights (low to high). */
export function windLoad(series: PointSeries, heights: readonly number[], ground: number): WindLoad {
  const n = series.times.length, hours = stepHours(series);
  const terms = termsAt(series, heights, { ground, bands: bandsAt(series.lat, series.lon) }, undefined);
  const sums = terms.map((t) => {
    const out = new Float32Array(WAYS * n);
    let from = 0, loose = 0;
    for (let i = 0; i < n; i++) {
      const o = i * TERMS;
      loose += t[o + T.snow]! * hours[i]!;
      while (series.times[i]!.getTime() - series.times[from]!.getTime() > LOOSE_HOURS * HOUR) { loose -= t[from * TERMS + T.snow]! * hours[from]!; from++; }
      const lies = loose >= LOOSE_MM;
      for (let d = 0; d < WAYS; d++) {
        const a = (d / WAYS) * 2 * Math.PI, over = lies ? Math.max(0, t[o + T.driftE]! * Math.sin(a) + t[o + T.driftN]! * Math.cos(a)) * hours[i]! : 0;
        out[d * n + i] = (i ? out[d * n + i - 1]! : 0) + over;
      }
    }
    return out;
  });
  return { series, ground, times: series.times, heights, sums };
}

/** The snow carried over an edge facing (east, north) at a height, between two times (kg a metre). */
export function carriedOver(l: WindLoad, east: number, north: number, height: number, from: number, to: number): number {
  const n = l.times.length, b = lastAt(l.times, to), a = lastAt(l.times, from);
  if (b < 0) return 0;
  const way = ((Math.round((Math.atan2(east, north) / (2 * Math.PI)) * WAYS) % WAYS) + WAYS) % WAYS;
  const at = (k: number) => l.sums[k]![way * n + b]! - (a >= 0 ? l.sums[k]![way * n + a]! : 0);
  const { heights } = l;
  if (height <= heights[0]!) return at(0);
  const k = heights.findIndex((h) => h >= height);
  if (k < 0) return at(heights.length - 1);
  const w = (height - heights[k - 1]!) / (heights[k]! - heights[k - 1]!);
  return at(k - 1) * (1 - w) + at(k) * w;
}

export type Cornice = 'none' | 'likely' | 'growing';

/** Whether a cornice likely hangs off an edge at a time, on snow `depth` cm deep. */
export function corniceAt(l: WindLoad, east: number, north: number, height: number, depth: number, t: number): Cornice {
  if (!(depth >= DEEP_ENOUGH)) return 'none';
  if (carriedOver(l, east, north, height, t - GROWING_HOURS * HOUR, t) >= GROWING_KG) return 'growing';
  return carriedOver(l, east, north, height, t - LOOK_BACK_DAYS * 24 * HOUR, t) >= LIKELY_KG ? 'likely' : 'none';
}

/** What a cornice's card says: the strongest wind over the edge (km/h, where it blew from, when) and the new snow (cm) of the last hours. */
export interface CorniceFacts { wind: { speed: number; dir: number; at: Date } | null; newSnow: number }

export function corniceFacts(l: WindLoad, east: number, north: number, height: number, t: number, growing: boolean): CorniceFacts {
  const { series } = l, end = lastAt(l.times, t), hours = stepHours(series), back = growing ? GROWING_HOURS : LOOK_BACK_DAYS * 24;
  const terms = termsAt(series, [height], { ground: l.ground, bands: bandsAt(series.lat, series.lon) }, undefined)[0]!;
  let wind: CorniceFacts['wind'] = null, most = 0, newSnow = 0;
  for (let i = end; i >= 0; i--) {
    const ago = (t - l.times[i]!.getTime()) / HOUR;
    if (ago >= Math.max(back, GROWING_HOURS)) break;
    const o = i * TERMS;
    if (ago < GROWING_HOURS) newSnow += (100 * terms[o + T.snow]! * hours[i]!) / terms[o + T.density]!;
    if (ago >= back || !(terms[o + T.driftE]! || terms[o + T.driftN]!)) continue;
    const p = windProfileAt(series.values, i, PROFILE_LEVELS);
    if (!p) continue;
    const w = terrainWind(p, height, l.ground), [e, n] = toUV(w.speed, w.dir), over = e * east + n * north;
    if (over > most) { most = over; wind = { speed: w.speed, dir: w.dir, at: l.times[i]! }; }
  }
  return { wind, newSnow };
}
