// The route every "Along the route" chart reads when none is picked (Kaden,
// Dec 15 2026, Round 9): the nearest peak on one side, the pin in the middle,
// the valley floor (the lowest ground within VALLEY_KM of the pin) on the other
// (Kaden, Dec 22 2026: peak ← pin → base). Straight lines over the terrain,
// heights every 20 m, times by Tobler's hiking function, leaving the pin at the
// cursor's time, up one way and down the other. Pure: the app gives it the terrain and the peaks.
import { metres, type LngLat } from './join';
import { hoursAlong, routeSamples, type Sample } from './route';
import type { RouteInUse } from './weather';

/** A peak this far from the pin or closer can be the one climbed. */
export const PEAK_KM = 15;
/** The valley floor is the lowest ground this close to the pin. */
export const VALLEY_KM = 3;
/** The peak must be at least this much higher than the pin, and this far away. */
export const MIN_CLIMB_M = 150;
export const MIN_PEAK_M = 400;

export interface Peak { name: string; height: number; lng: number; lat: number }

/** The nearest peak higher than the pin, within PEAK_KM. */
export function nearestPeak(pin: { lng: number; lat: number }, pinHeight: number, peaks: readonly Peak[]): Peak | null {
  let best: Peak | null = null, bd = PEAK_KM * 1000;
  for (const p of peaks) {
    // A peak worth climbing: clearly higher than the pin and not where it already stands.
    if (!(p.height > pinHeight + MIN_CLIMB_M)) continue;
    const d = metres([pin.lng, pin.lat], [p.lng, p.lat]);
    if (d >= MIN_PEAK_M && d < bd) { bd = d; best = p; }
  }
  return best;
}

/** The lowest ground within VALLEY_KM of the pin, looked for on a grid about every 150 m. */
export function valleyFloor(pin: { lng: number; lat: number }, heightAt: (lng: number, lat: number) => number): { lng: number; lat: number; e: number } {
  const step = 150, r = VALLEY_KM * 1000;
  const dLat = 1 / 111_320, dLng = dLat / Math.max(0.05, Math.cos((pin.lat * Math.PI) / 180));
  let best = { lng: pin.lng, lat: pin.lat, e: heightAt(pin.lng, pin.lat) };
  for (let y = -r; y <= r; y += step) {
    for (let x = -r; x <= r; x += step) {
      if (x * x + y * y > r * r) continue;
      const lng = pin.lng + x * dLng, lat = pin.lat + y * dLat;
      const e = heightAt(lng, lat);
      if (Number.isFinite(e) && e < best.e) best = { lng, lat, e };
    }
  }
  return best;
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
 * The fallback route, laid out nearest peak ← pin → valley floor, with arrival
 * times counted from `start` at the pin, out each way. Null with no peak near.
 */
export function peakPinValley(pin: { lng: number; lat: number }, peaks: readonly Peak[], heightAt: (lng: number, lat: number) => number, start: Date): RouteInUse | null {
  const peak = nearestPeak(pin, heightAt(pin.lng, pin.lat), peaks);
  if (!peak) return null;
  const valley = valleyFloor(pin, heightAt);
  const down = metres([pin.lng, pin.lat], [valley.lng, valley.lat]) > 0;
  const line: LngLat[] = [[peak.lng, peak.lat], [pin.lng, pin.lat]];
  // A pin already on the lowest ground has no way down.
  if (down) line.push([valley.lng, valley.lat]);
  const { samples } = routeSamples(line, heightAt, 20, true, true, 'one-way');
  if (samples.length < 2) return null;
  const at = down ? nearestSample(samples, pin.lng, pin.lat) : samples.length - 1;
  const hours = hoursFrom(samples, at);
  return {
    name: down ? `${peak.name}, the pin and the valley` : `${peak.name} and the pin`,
    fallback: true,
    startAt: at,
    points: samples.map((x, k) => ({ lng: x.lng, lat: x.lat, d: x.d, e: x.e, t: new Date(start.getTime() + hours[k]! * 3_600_000) })),
    keys: [{ i: 0, n: 1, name: peak.name }, { i: at, n: 2, name: 'Pin' }, ...(down ? [{ i: samples.length - 1, n: 3, name: 'Valley floor' }] : [])],
  };
}
