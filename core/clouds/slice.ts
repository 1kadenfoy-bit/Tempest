// The line a side view of the clouds runs along (Kaden, Dec 25 2026: "select a
// direction like E to W or N to S or NE to SW"): its places through the pin,
// and the air read along it. Pure sums, no UI.
import type { AirLevel } from './clouds';
import { cellAt, columnAt, type AirBox } from './volume';

/** The directions offered. Each picture runs from its west end to its east end; north to south for the last kind. */
export const SIDES = ['ew', 'ns', 'nesw', 'nwse'] as const;
export type Side = (typeof SIDES)[number];
export const isSide = (v: unknown): v is Side => SIDES.includes(v as Side);

/** Where each picture's right end lies from the pin, as a compass bearing. */
const RIGHT: Record<Side, number> = { ew: 90, ns: 180, nesw: 45, nwse: 135 };
const KM_PER_DEGREE = 111.32;

export interface Place { lon: number; lat: number }

/** `n` places spread evenly along the line, from its left end to its right end, `halfKm` each side of the pin. */
export function sidePlaces(pin: Place, side: Side, halfKm: number, n: number): Place[] {
  const a = (RIGHT[side] * Math.PI) / 180;
  const east = (Math.sin(a) * halfKm) / (KM_PER_DEGREE * Math.max(0.05, Math.cos((pin.lat * Math.PI) / 180)));
  const north = (Math.cos(a) * halfKm) / KM_PER_DEGREE;
  return Array.from({ length: n }, (_, k) => {
    const f = n > 1 ? (k / (n - 1)) * 2 - 1 : 0;
    return { lon: pin.lon + east * f, lat: pin.lat + north * f };
  });
}

/** The box that holds the places, with a little room round them. */
export function boxAround(places: readonly Place[], room = 0.01): AirBox['bbox'] {
  const lons = places.map((p) => p.lon), lats = places.map((p) => p.lat);
  return [Math.min(...lons) - room, Math.min(...lats) - room, Math.max(...lons) + room, Math.max(...lats) + room];
}

/** The columns of air over the places. */
export function columnsAlong(air: AirBox, places: readonly Place[]): AirLevel[][] {
  return places.map((p) => { const c = cellAt(air, p.lon, p.lat); return c ? columnAt(air, ...c) : []; });
}
