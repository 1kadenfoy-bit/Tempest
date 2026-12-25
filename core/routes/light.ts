// Sun or shade along a walk (Routes): the places on it whose surroundings are
// looked at, and what the sun does at each part of it at any time. What
// shades a place comes from core/sun/shade.ts. No UI.
import { lightAt, type Light, type Surroundings } from '../sun/shade';
import type { Sample } from './route';

/** Places on the walk are about this far apart (m), further on a long one. */
const APART_M = 200;
/** No more than about this many places. */
const MOST = 80;

export interface LightPlaces {
  /** The places looked at. */
  places: { lng: number; lat: number }[];
  /** For each sample of the walk, which of them stands for it. */
  of: number[];
}

/** One place for each stretch of the walk; ground walked twice, as on the way back, is looked at once. */
export function lightPlaces(samples: readonly Sample[]): LightPlaces {
  const side = Math.max(APART_M, samples.at(-1)!.d / MOST) / 111_320;
  const wide = side / Math.max(0.05, Math.cos((samples[0]!.lat * Math.PI) / 180));
  const known = new Map<string, number>(), places: LightPlaces['places'] = [];
  const of = samples.map((s) => {
    const key = `${Math.floor(s.lng / wide)},${Math.floor(s.lat / side)}`;
    let k = known.get(key);
    if (k === undefined) { k = places.length; known.set(key, k); places.push({ lng: s.lng, lat: s.lat }); }
    return k;
  });
  return { places, of };
}

/** What the sun does at a sample of the walk at a time. */
export type LightAlong = (sample: number, t: Date) => Light;

export const lightAlong = (at: LightPlaces, around: readonly Surroundings[]): LightAlong =>
  (i, t) => { const k = at.of[i]!, p = at.places[k]!; return lightAt(t, p.lat, p.lng, around[k]!); };
