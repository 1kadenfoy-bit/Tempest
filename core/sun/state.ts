// What the Sun layer holds, set by the app's wiring (app/sun) and read by the
// layer (layers/sun), so the layer never sees a provider. Pure state, no UI.
import type { PointSeries } from '../vocabulary';
import { dayStart } from '../time/window';
import { breakdown, type UvBreakdown } from './correction';
import type { Surroundings } from './shade';

/** The UV model, as the layer names it. */
export interface UvSource {
  /** "GFS". */
  short: string;
  /** "NOAA GFS via Open-Meteo". */
  label: string;
  gridKm: number;
}

export interface SunState {
  source: UvSource | null;
  /** The model run the UV comes from. */
  run: Date | null;
  /** The pin's hourly UV (uv_index, uv_index_clear_sky), or null while loading. */
  series: PointSeries | null;
  /** Why there is no series, in plain words, or null. */
  problem: string | null;
  /** UV on screen (for the In view line), with each cell's place. */
  view: { lon: number; lat: number; value: number }[];
  cursor: Date | null;
  pin: { lat: number; lon: number } | null;
  /** What the corrected UV at the pin needs, or null while loading. */
  adjust: PinAdjust | null;
  /** What stands around the pin and can shade it: null while it is read, 'unknown' where it cannot be. */
  around: Surroundings | 'unknown' | null;
  /** The map shows the corrected UV (the 'uv' setting); the chart follows it. */
  corrected: boolean;
}

/** The snow around the pin on one day. */
export interface PinSnow {
  /** "HRDPS", "GFS". */
  model: string;
  /** The local snow line (m); −Infinity: white everywhere around, Infinity: no snow around; null: no data. */
  line: number | null;
  /** Share (0..1) of the land within about 10 km above the snow line, or null. */
  share: number | null;
}

export interface PinAdjust {
  /** The pin's own height (m). */
  elevation: number | null;
  /** The model's smoothed ground there (m). */
  ground: number | null;
  /** By day (dayKey). */
  snow: Record<string, PinSnow>;
}

let state: SunState = { source: null, run: null, series: null, problem: null, view: [], cursor: null, pin: null, adjust: null, around: null, corrected: true };

export function sunState(): SunState { return state; }
export function setSunState(patch: Partial<SunState>): void { state = { ...state, ...patch }; }

/**
 * The series' step for a time: the last step at or before it (the GFS files
 * are hourly to 5 days, then every 3 hours), or −1 before the first or more
 * than 3 hours past the last. Readouts use real model steps.
 */
export function uvIndexAt(s: PointSeries | null, t: Date | null): number {
  if (!s || !t || !s.times.length) return -1;
  const x = t.getTime();
  let i = -1;
  for (let k = 0; k < s.times.length && s.times[k]!.getTime() <= x; k++) i = k;
  if (i < 0 || x - s.times[i]!.getTime() >= 3 * 3_600_000) return -1;
  return i;
}

/** A value at step i, or null. */
export function uvValue(s: PointSeries | null, i: number, clear = false): number | null {
  if (!s || i < 0) return null;
  const v = (clear ? s.values.uv_index_clear_sky : s.values.uv_index)?.[i];
  return v === undefined || !Number.isFinite(v) ? null : v;
}

/** The day a time falls in, as the snow is kept. */
export const dayKey = (t: Date): string => dayStart(t).toISOString();

/** The snow around the pin for the day holding t, or null. */
export function snowOn(s: SunState, t: Date): PinSnow | null {
  return s.adjust?.snow[dayKey(t)] ?? null;
}

/** The model's value at step i and each factor for the pin, or null with no value. */
export function pinBreakdown(s: SunState, i: number, clear = false): UvBreakdown | null {
  const v = uvValue(s.series, i, clear);
  if (v === null || !s.series) return null;
  const a = s.adjust;
  const gap = a && a.elevation !== null && a.ground !== null ? a.elevation - a.ground : null;
  return breakdown(v, gap, snowOn(s, s.series.times[i]!)?.share ?? null);
}

/** The UV at time t for someone at a height near the pin, as the layer shows it (the model's, or corrected for that height and the snow around); null with no value. */
export function uvAtHeight(s: SunState, t: Date, height: number): number | null {
  const v = uvValue(s.series, uvIndexAt(s.series, t));
  if (v === null || !s.corrected) return v;
  const ground = s.adjust?.ground ?? null;
  return breakdown(v, ground === null ? null : height - ground, snowOn(s, t)?.share ?? null).total;
}

/** The value shown at step i: the model's, or the corrected one. */
export function uvShown(s: SunState, i: number, clear: boolean, corrected: boolean): number | null {
  return corrected ? (pinBreakdown(s, i, clear)?.total ?? null) : uvValue(s.series, i, clear);
}
