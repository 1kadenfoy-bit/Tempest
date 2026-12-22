// The weather along a route (Kaden, Dec 15 2026, Rounds 5–9): at each point,
// its own height and the time the walker gets there, read from the pin's
// model column. The column's temperature and humidity profile give the air
// and the rain/snow split at that height, its wind profile the wind; amounts
// are the column's own, step by step. Readouts use real model steps (the step
// holding the arrival time). Pure: no UI.
//
// The route in use is held here, so every layer's "Along the route" chart
// reads the same one: the route picked on the Routes layer, or, with none,
// the nearest peak, the pin and the valley floor, with the pin in the middle.
import type { PointSeries } from '../vocabulary';
import { PROFILE_LEVELS } from '../vocabulary';
import { isComplete, moistProfileAt, profileAt } from '../temperature/profile';
import { sampleProfile } from '../temperature/toposcale';
import { kucheraRatio, wetBulbAt } from '../temperature/wet-bulb';
import { shareFromWetBulb, typeFromShare, type PrecipType } from '../precip/type';
import { terrainWind, windProfileAt } from '../wind/wind';

/** One point of the route in use: where, how high, how far along, and when the walker is there. */
export interface RoutePoint { lng: number; lat: number; d: number; e: number; t: Date }

/** The route every layer's "Along the route" chart reads. */
export interface RouteInUse {
  name: string;
  /** True for the peak ← pin → valley route used when none is picked. */
  fallback: boolean;
  points: RoutePoint[];
  /** The point the walk leaves from, as an index into points, when it is not the first: distances and times count from it, both ways. */
  startAt?: number | undefined;
  /** Numbered key points: index into points, and the name. */
  keys: { i: number; n: number; name: string }[];
}

let picked: RouteInUse | null = null;
let fallback: RouteInUse | null = null;
let version = 0;
/** The route picked or drawn on the Routes layer (null when none). */
export function setRouteInUse(r: RouteInUse | null): void { picked = r; version++; }
/** The peak ← pin → valley route, used while none is picked. */
export function setFallbackRoute(r: RouteInUse | null): void { fallback = r; version++; }
export function routeInUse(): RouteInUse | null { return picked ?? fallback; }
/** Changes whenever the route changes, for caches. */
export function routeVersion(): number { return version; }

/** The model step holding t (the last step at or before it), or −1 outside the series. */
export function stepAt(s: PointSeries, t: Date): number {
  const x = t.getTime();
  const times = s.times;
  if (!times.length || x < times[0]!.getTime() - s.stepHours * 3_600_000 || x > times[times.length - 1]!.getTime() + s.stepHours * 3_600_000) return -1;
  let best = 0;
  for (let i = 0; i < times.length; i++) if (times[i]!.getTime() <= x) best = i;
  return best;
}

/** Air temperature at height z at step i: the model's profile sampled at z (or its 2 m air without heights). */
export function tempAt(s: PointSeries, i: number, z: number): number {
  if (s.values.geopotential_height_850hPa === undefined) return s.values.temperature_2m?.[i] ?? NaN;
  const p = profileAt(s.values, i);
  return isComplete(p) ? sampleProfile(p.gh, p.temp, z) : NaN;
}

/** Wind at height z at step i, where the model's ground is `ground`: speed, gust (km/h) and the direction it comes from. */
export function windAt(s: PointSeries, i: number, z: number, ground: number): { speed: number; gust: number; dir: number } {
  if (s.values.geopotential_height_850hPa === undefined) {
    const sp = s.values.wind_speed_10m?.[i] ?? NaN;
    return { speed: sp, gust: s.values.wind_gusts_10m?.[i] ?? sp, dir: s.values.wind_direction_10m?.[i] ?? NaN };
  }
  const p = windProfileAt(s.values, i, PROFILE_LEVELS);
  if (!p) return { speed: NaN, gust: NaN, dir: NaN };
  const w = terrainWind(p, z, ground);
  return { speed: w.speed, gust: w.gust, dir: w.dir };
}

/**
 * What falls at height z in step i: water (mm), its snow share from the
 * wet-bulb at z, the type, and the snow depth (cm) at the Kuchera ratio. Where
 * the column has no humidity, the model's own snow share.
 */
export function fallAt(s: PointSeries, i: number, z: number): { mm: number; share: number; type: PrecipType; snowCm: number; rainMm: number } {
  const mm = s.values.precipitation?.[i] ?? NaN;
  if (!Number.isFinite(mm)) return { mm: NaN, share: NaN, type: 'rain', snowCm: NaN, rainMm: NaN };
  const p = moistProfileAt(s.values, i);
  const swe = s.values.snowfall_water_equivalent?.[i];
  const share = p ? shareFromWetBulb(wetBulbAt(p, z)) : mm > 0 && swe !== undefined && Number.isFinite(swe) ? Math.min(1, Math.max(0, swe / mm)) : 0;
  const ratio = p ? kucheraRatio(p, z) : 10;
  return { mm, share, type: typeFromShare(share), snowCm: (mm * share * ratio) / 10, rainMm: mm * (1 - share) };
}

/** The steps within `hours` around t (at least the step holding t). */
export function stepsAround(s: PointSeries, t: Date, hours: number): number[] {
  const i = stepAt(s, t);
  if (i < 0) return [];
  const half = (hours * 3_600_000) / 2;
  const out = s.times.flatMap((x, k) => (Math.abs(x.getTime() - t.getTime()) <= half ? [k] : []));
  return out.length ? out : [i];
}

/** Each key point's weather tile (Kaden, Round 5 board): temperature, snow and wind, and a watch line when it matters. */
export interface PointWeather {
  temp: number;
  /** Snow (cm) and rain (mm) falling over the 3 hours around the arrival. */
  snowCm: number;
  rainMm: number;
  wind: number;
  gust: number;
  dir: number;
  /** What to watch for here, or null when nothing stands out. */
  watch: string | null;
}

/** A gust this strong or stronger is worth a watch line (km/h): hard to stand and walk in on a ridge. */
export const GUST_WATCH = 60;
/** Rain this heavy (mm over the 3 hours) on snow is worth a watch line. */
export const RAIN_ON_SNOW_MM = 2;

export interface WatchContext {
  /** True when the sun is down at the arrival time. */
  dark: boolean;
  /** The avalanche danger level (1–5) for the point's band on its day, as issued, if known. */
  danger: number | null;
  /** True when the model has snow lying at the pin (its snow depth at least 5 cm). */
  snowLying: boolean;
}

/** The weather at a point: its height z, the arrival time t; `ground` is the model's own ground at the pin. */
export function pointWeather(s: PointSeries, z: number, t: Date, ground: number, ctx: WatchContext): PointWeather | null {
  const i = stepAt(s, t);
  if (i < 0) return null;
  const temp = tempAt(s, i, z);
  const w = windAt(s, i, z, ground);
  let snowCm = 0, rainMm = 0;
  for (const k of stepsAround(s, t, 3)) {
    const f = fallAt(s, k, z);
    if (Number.isFinite(f.mm)) { snowCm += f.snowCm; rainMm += f.rainMm; }
  }
  // One watch line, the most serious first.
  const watch = ctx.danger !== null && ctx.danger >= 4 ? `Avalanche danger ${ctx.danger}`
    : Number.isFinite(w.gust) && w.gust >= GUST_WATCH ? `Gusts ${Math.round(w.gust)} km/h`
    : rainMm >= RAIN_ON_SNOW_MM && ctx.snowLying ? 'Rain on snow'
    : ctx.dark ? 'After dark'
    : null;
  return { temp, snowCm, rainMm, wind: w.speed, gust: w.gust, dir: w.dir, watch };
}
