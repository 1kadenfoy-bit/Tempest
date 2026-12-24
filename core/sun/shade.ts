// When a place is in the sun and when something stands in the way (Kaden, Dec
// 24 2026: "Add a card element that says if that specific location is in the
// sun or shade and at what time of day… partial shade from things like forest
// and complete shade from things like mountains or large objects").
//
// Full shade: the ground or a building is higher than the sun as seen from
// there. The skyline is measured from the map's own heights once for a place,
// in every direction, and the sun's path is laid against it. Partial shade:
// the sun is over the skyline, and the place stands in forest. Clouds are not
// part of it.
import { sunPosition, SUN_HORIZON } from './astro';

export type Light = 'sun' | 'trees' | 'mountain' | 'building' | 'down';
export interface LightSpan { from: Date; to: Date; light: Light }

/** How high the skyline stands in each direction, in degrees; the first straight north, then clockwise and evenly apart. */
export interface Skyline { ground: number[]; buildings: number[] }
/** What stands around a place. `forest`: null where the map does not know. */
export interface Surroundings { skyline: Skyline; forest: boolean | null }

/** Directions measured, one every 3 degrees: the sun is half a degree wide, and moves this far in 12 minutes. */
export const DIRECTIONS = 120;
/** Eyes above the ground (m). */
const EYES_M = 1.6;
const EARTH_M = 6_371_000;
/** Light bends a little with the Earth, so far mountains stand higher than the curve alone would have them. */
const BENDING = 0.13;
const RAD = Math.PI / 180;
const M_PER_DEGREE = 111_320;

/** The nearest ground counted: closer in, the heights are the slope the place stands on, read from two or three pixels. */
export const NEAREST_M = 60;
export const FARTHEST_M = 40_000;
/** How far apart the ground is looked at: every 30 m nearby, then a fortieth of the distance. */
export function reaches(): number[] {
  const out: number[] = [];
  for (let d = NEAREST_M; d <= FARTHEST_M; d += Math.max(30, d / 40)) out.push(d);
  return out;
}

/** The place this far away in this direction (flat Earth: good to a few metres over these distances). */
export function placeAt(lng: number, lat: number, bearing: number, metres: number): { lng: number; lat: number } {
  const b = bearing * RAD;
  return { lng: lng + (Math.sin(b) * metres) / (M_PER_DEGREE * Math.cos(lat * RAD)), lat: lat + (Math.cos(b) * metres) / M_PER_DEGREE };
}

/** How high something stands over the level line of sight, in degrees. */
const rise = (height: number, metres: number) => Math.atan2(height - EYES_M - (metres * metres * (1 - BENDING)) / (2 * EARTH_M), metres) / RAD;

/** The ground's skyline. `heightAt` gives the ground in metres, or null where it is not known. */
export function groundSkyline(lng: number, lat: number, here: number, heightAt: (lng: number, lat: number, metres: number) => number | null): number[] {
  const far = reaches();
  return Array.from({ length: DIRECTIONS }, (_, k) => {
    let top = -90;
    for (const d of far) {
      const p = placeAt(lng, lat, (k * 360) / DIRECTIONS, d);
      const h = heightAt(p.lng, p.lat, d);
      if (h !== null) top = Math.max(top, rise(h - here, d));
    }
    return top;
  });
}

/** A building: its outline in metres east and north of the place, and its height. */
export interface Block { ring: readonly (readonly [east: number, north: number])[]; height: number }

/** The buildings' skyline; one the place stands in does not count. */
export function buildingSkyline(blocks: readonly Block[]): number[] {
  const out = new Array<number>(DIRECTIONS).fill(-90);
  for (const b of blocks) {
    let crossings = 0;
    const near = new Map<number, number>();
    b.ring.forEach((q, i) => {
      const p = b.ring[(i + b.ring.length - 1) % b.ring.length]!;
      if ((p[1] > 0) !== (q[1] > 0) && 0 < ((q[0] - p[0]) * -p[1]) / (q[1] - p[1]) + p[0]) crossings++;
      for (let k = 0; k < DIRECTIONS; k++) {
        // Where the line of sight meets this wall: s along the sight, t along the wall.
        const a = ((k * 360) / DIRECTIONS) * RAD, dx = Math.sin(a), dy = Math.cos(a);
        const ex = q[0] - p[0], ey = q[1] - p[1], det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) continue;
        const s = (p[0] * ey - p[1] * ex) / det, t = (p[0] * dy - p[1] * dx) / det;
        if (s > 0 && t >= 0 && t <= 1) near.set(k, Math.min(near.get(k) ?? Infinity, s));
      }
    });
    if (crossings % 2) continue;
    for (const [k, d] of near) out[k] = Math.max(out[k]!, rise(b.height, Math.max(1, d)));
  }
  return out;
}

/** The skyline between two measured directions. */
function toward(line: readonly number[], azimuth: number): number {
  const x = (((azimuth % 360) + 360) % 360) / (360 / line.length), k = Math.floor(x);
  return line[k % line.length]! * (1 - (x - k)) + line[(k + 1) % line.length]! * (x - k);
}

/** What the sun does to a place at one time. */
export function lightAt(t: Date, lat: number, lng: number, around: Surroundings): Light {
  const s = sunPosition(t, lat, lng);
  if (s.altitude < SUN_HORIZON) return 'down';
  // Low light is bent upwards: a sun just under the skyline by the numbers is still seen.
  const seen = s.altitude + (s.altitude < 5 ? 0.5 * (1 - s.altitude / 5) : 0);
  if (seen < toward(around.skyline.ground, s.azimuth)) return 'mountain';
  if (seen < toward(around.skyline.buildings, s.azimuth)) return 'building';
  return around.forest ? 'trees' : 'sun';
}

/** The times from one to another, joined where the light is the same. */
export function lightSpans(from: Date, to: Date, lat: number, lng: number, around: Surroundings, stepMinutes = 5): LightSpan[] {
  const out: LightSpan[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += stepMinutes * 60_000) {
    const light = lightAt(new Date(t), lat, lng, around), end = new Date(Math.min(to.getTime(), t + stepMinutes * 60_000));
    const last = out.at(-1);
    if (last?.light === light) last.to = end; else out.push({ from: new Date(t), to: end, light });
  }
  return out;
}
