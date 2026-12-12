// What the Sun layer holds, set by the app's wiring (app/sun) and read by the
// layer (layers/sun), so the layer never sees a provider. Pure state, no UI.
import type { PointSeries } from '../vocabulary';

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
}

let state: SunState = { source: null, run: null, series: null, problem: null, view: [], cursor: null, pin: null };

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
