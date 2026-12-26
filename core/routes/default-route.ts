// The route every "Along the route" chart reads when none is picked (Kaden,
// Dec 15 2026, Round 9): the peak over the pin on one side, the pin in the
// middle, the valley floor under it on the other (Kaden, Dec 22 2026: peak ←
// pin → base). Both are the ends of the slope the pin stands on
// (core/elevation/slope-ends.ts); a pin on one of them is that end (Kaden, Dec
// 26 2026). Straight lines over the terrain, heights every 20 m, times by
// Tobler's hiking function, leaving the pin at the cursor's time, up one way and
// down the other. Pure: the app gives it the terrain and the peaks.
import { footOf, topOf, type GroundSquare, type SlopeEnd } from '../elevation/slope-ends';
import { metres, type LngLat } from './join';
import { hoursAlong, routeSamples, type Sample } from './route';
import type { RouteInUse } from './weather';

/** The ground looked at: this far from the pin each way, a height every CELL_M. */
export const REACH_M = 6000;
export const CELL_M = 60;
/** A named peak this close to a top is that top; a pin this close to a named peak stands on it. */
export const NAME_M = 250;
export const ON_PEAK_M = 100;

/** What the valley's end is called, and a top with no name on the map. */
export const VALLEY = 'Valley floor';
export const UNNAMED = 'Peak';

type HeightAt = (lng: number, lat: number) => number;
interface Place { lng: number; lat: number }
export interface Peak { name: string; height: number; lng: number; lat: number }
/** Both ends of the pin's slope; `here`: the pin stands on it. A top with no name on the map is called Peak. */
export interface PinSlope { peak: { name: string; lng: number; lat: number } | 'here'; valley: Place | 'here' }

const nearestTo = (at: Place, peaks: readonly Peak[], within: number): Peak | null => {
  let best: Peak | null = null, bd = within;
  for (const p of peaks) { const d = metres([at.lng, at.lat], [p.lng, p.lat]); if (d <= bd) { bd = d; best = p; } }
  return best;
};

/** The top and the foot of the slope the pin stands on; null where no mountain stands over it. */
export function slopeOf(pin: Place, peaks: readonly Peak[], heightAt: HeightAt): PinSlope | null {
  const half = Math.round(REACH_M / CELL_M), side = 2 * half + 1;
  const dLat = CELL_M / 111_320, dLng = dLat / Math.max(0.05, Math.cos((pin.lat * Math.PI) / 180));
  const placeOf = (x: number, y: number): Place => ({ lng: pin.lng + (x - half) * dLng, lat: pin.lat - (y - half) * dLat });
  const data = new Float32Array(side * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) data[y * side + x] = heightAt(pin.lng + (x - half) * dLng, pin.lat - (y - half) * dLat);
  const ground: GroundSquare = { side, cellM: CELL_M, data };
  const nameAt = (e: SlopeEnd) => nearestTo(placeOf(e.x, e.y), peaks, NAME_M);
  const top = nearestTo(pin, peaks, ON_PEAK_M) ? 'here' : topOf(ground, (x, y) => !!nearestTo(placeOf(x, y), peaks, NAME_M));
  if (!top) return null;
  const foot = footOf(ground);
  return {
    peak: top === 'here' ? top : nameAt(top) ?? { name: UNNAMED, ...placeOf(top.x, top.y) },
    valley: foot === 'here' ? foot : placeOf(foot.x, foot.y),
  };
}

/** The point of a route nearest a place. */
function nearestSample(samples: readonly Sample[], lng: number, lat: number): number {
  let best = 0, bd = Infinity;
  samples.forEach((x, i) => { const d = metres([x.lng, x.lat], [lng, lat]); if (d < bd) { bd = d; best = i; } });
  return best;
}

/** Hours from sample `i` out to every other one, walking away from it both ways. */
function hoursFrom(samples: readonly Sample[], i: number): number[] {
  const back = samples.slice(0, i + 1).reverse().map((x) => ({ ...x, d: samples[i]!.d - x.d }));
  const toStart = hoursAlong(back, 'hike', 'moderate').reverse();
  const toEnd = hoursAlong(samples.slice(i), 'hike', 'moderate');
  return [...toStart, ...toEnd.slice(1)];
}

/**
 * The fallback route, laid out peak ← pin → valley floor, with arrival times
 * counted from `start` at the pin, out each way. An end the pin stands on is
 * left out; null when it stands on both.
 */
export function peakPinValley(pin: Place, slope: PinSlope, heightAt: HeightAt, start: Date): RouteInUse | null {
  const { peak, valley } = slope;
  const up = peak !== 'here', down = valley !== 'here';
  const line: LngLat[] = [[pin.lng, pin.lat]];
  if (up) line.unshift([peak.lng, peak.lat]);
  if (down) line.push([valley.lng, valley.lat]);
  if (line.length < 2) return null;
  const { samples } = routeSamples(line, heightAt, 20, true, true, 'one-way');
  if (samples.length < 2) return null;
  const last = samples.length - 1;
  const at = !up ? 0 : !down ? last : nearestSample(samples, pin.lng, pin.lat);
  const hours = hoursFrom(samples, at);
  const ends = [...(up ? [{ i: 0, name: peak.name }] : []), { i: at, name: 'Pin' }, ...(down ? [{ i: last, name: VALLEY }] : [])];
  return {
    name: !up ? 'Pin on the peak, valley' : !down ? 'Nearest peak, pin in the valley' : 'Nearest peak, pin, valley',
    fallback: true,
    startAt: at,
    points: samples.map((x, k) => ({ lng: x.lng, lat: x.lat, d: x.d, e: x.e, t: new Date(start.getTime() + hours[k]! * 3_600_000) })),
    keys: ends.map((k, n) => ({ ...k, n: n + 1 })),
  };
}
