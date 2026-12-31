// The wind at the pin's own height, at every step of its series: what the wind
// layer shows and what the feels-like is worked out from, so the two always
// agree (Kaden, Dec 27 2026: −10° with 40 km/h of wind said no wind chill).
import { PROFILE_LEVELS, type PointSeries } from '../vocabulary';
import { terrainWind, windProfileAt } from './wind';

export interface PinWind { times: Date[]; speed: number[]; gust: number[]; dir: number[] }

/** The model's own ground under the pin at step i, by model (the segment's); the pin's own height where it could not be read (10 m wind). */
export function groundAt(s: PointSeries, i: number, elevation: number, ground: Record<string, number> | null | undefined): number {
  const t = s.times[i]!;
  const seg = s.segments?.find((x) => t >= x.from && t <= x.to);
  return ground?.[seg?.model ?? ''] ?? ground?.[s.label.model] ?? Math.max(0, elevation);
}

const memo = new WeakMap<PointSeries, Map<string, PinWind>>();
/** Speed, gust (km/h) and direction at the pin's height for every step of a series. */
export function windAtPin(s: PointSeries, elevation: number, ground: Record<string, number> | undefined): PinWind {
  const z = Math.max(0, elevation);
  const key = `${z}|${JSON.stringify(ground ?? {})}`;
  let byKey = memo.get(s);
  if (!byKey) { byKey = new Map(); memo.set(s, byKey); }
  const hit = byKey.get(key);
  if (hit) return hit;
  const speed: number[] = [], gust: number[] = [], dir: number[] = [];
  s.times.forEach((_, i) => {
    // A model without height data (ECMWF IFS, picked by hand; Dec 5): its own 10 m wind and gust, with no terrain detail.
    if (s.values.geopotential_height_850hPa === undefined) {
      const sp = s.values.wind_speed_10m?.[i] ?? NaN;
      speed.push(sp); gust.push(s.values.wind_gusts_10m?.[i] ?? sp); dir.push(s.values.wind_direction_10m?.[i] ?? NaN);
      return;
    }
    const p = windProfileAt(s.values, i, PROFILE_LEVELS);
    if (!p) { speed.push(NaN); gust.push(NaN); dir.push(NaN); return; }
    const w = terrainWind(p, z, groundAt(s, i, elevation, ground));
    speed.push(w.speed); gust.push(w.gust); dir.push(w.dir);
  });
  const v = { times: s.times, speed, gust, dir };
  byKey.set(key, v);
  return v;
}
