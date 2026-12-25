// The hikes Find lists: those in the map's area, filtered by length, climb and
// where they go, closest to the middle of the map first (Kaden's concept D,
// Dec 12 2026). The hikes come from core/routes/hike-files.ts. No UI here.
import { FLAGS, type HikeKind, type TrailEntry } from './hike-files.ts';
import { metres, type LngLat } from './join.ts';

/** The whole trip's length: out and back is twice the trail. */
export const tripMetres = (t: TrailEntry): number => (t.shape === 'out-and-back' ? 2 * t.m : t.m);

/** Where a hike goes: to a peak, a lake, falls, a viewpoint, or to or past a campsite or hut to stay at. */
export type ActivityFilter = 'any' | 'peak' | 'lake' | 'falls' | 'view' | 'camp';
const GOES: Record<Exclude<ActivityFilter, 'any'>, readonly HikeKind[]> = {
  peak: ['peak'], lake: ['lake'], falls: ['waterfall'], view: ['viewpoint', 'pass', 'glacier', 'sight'], camp: ['camp', 'hut'],
};

/**
 * A from-to range for the length and climb filters (Kaden, Dec 13: two-sided
 * sliders). The top is Infinity when the slider sits at its end: "30 km or more".
 */
export type Range = [lo: number, hi: number];
export const ANY: Range = [0, Infinity];
export interface Slider { max: number; step: number }
/** Trip length, metres: 0 to 30 km in 1 km steps. */
export const LENGTH_SLIDER: Slider = { max: 30_000, step: 1000 };
/** Climb, metres: 0 to 2,000 m in 100 m steps. */
export const GAIN_SLIDER: Slider = { max: 2000, step: 100 };

/** Two slider ends as a range: on the steps, inside the slider, the low end never above the high one; the top end means no limit. */
export function clampRange(a: number, b: number, s: Slider): Range {
  const snap = (v: number) => Math.min(s.max, Math.max(0, Math.round(v / s.step) * s.step));
  const lo = snap(Math.min(a, b)), hi = snap(Math.max(a, b));
  return [lo, hi >= s.max ? Infinity : hi];
}

export const isAny = (r: Range): boolean => r[0] <= 0 && r[1] === Infinity;

export const ACTIVITIES: [ActivityFilter, string][] = [['any', 'Anywhere'], ['peak', 'A peak'], ['lake', 'A lake'], ['falls', 'A waterfall'], ['view', 'A view'], ['camp', 'A camp']];

/**
 * City streets with a walking or cycling lane are in the map's data as trails. They are not offered as hikes
 * (Kaden, Dec 24 2026: "cities need to be improved"); typing the name still finds one.
 */
const STREET = /\b(Street|Avenue|Boulevard|Bikeway|Bike Route|Viaduct|Highway|Mall|Crescent|Drive)$|^(Boulevard|Rue|Avenue|Chemin) /;
export const isStreet = (t: Pick<TrailEntry, 'name' | 'kind'>): boolean => (t.kind === 'trail' || t.kind === 'loop') && STREET.test(t.name);

/** How far the trail's nearest point is from a place, metres. */
export function distanceTo(t: TrailEntry, p: LngLat): number {
  let best = Infinity;
  for (const q of t.line) best = Math.min(best, metres(q, p));
  return best;
}

/** At least how far it is: to the box the trail lies in. */
function boxDistance([w, s, e, n]: TrailEntry['bbox'], p: LngLat): number {
  return metres([Math.min(e, Math.max(w, p[0])), Math.min(n, Math.max(s, p[1]))], p);
}

const touches = (a: TrailEntry['bbox'], b: TrailEntry['bbox']) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export interface ListAsk {
  /** The map's area. */
  view: [number, number, number, number];
  centre: LngLat;
  length: Range;
  gain: Range;
  activity: ActivityFilter;
}

/** The hikes in the map's area that fit the filters, closest first. A climb filter keeps only those whose climb is known. */
export function listTrails(all: readonly TrailEntry[], ask: ListAsk, max = 50): TrailEntry[] {
  const kept = all.filter((t) => {
    if (isStreet(t) || !touches(t.bbox, ask.view)) return false;
    const trip = tripMetres(t);
    if (trip < ask.length[0] || trip > ask.length[1]) return false;
    if (ask.activity !== 'any' && !GOES[ask.activity].includes(t.kind) && !(ask.activity === 'camp' && t.flags & FLAGS.camp)) return false;
    return isAny(ask.gain) || t.climb !== undefined && t.climb >= ask.gain[0] && t.climb <= ask.gain[1];
  }).map((t) => ({ t, d: boxDistance(t.bbox, ask.centre) })).sort((a, b) => a.d - b.d);
  // The closest boxes hold the closest trails: lines are measured only until no box left could be closer.
  const best: { t: TrailEntry; d: number }[] = [];
  for (const { t, d } of kept) {
    if (best.length === max && d >= best[max - 1]!.d) break;
    const x = { t, d: distanceTo(t, ask.centre) };
    if (best.length === max && x.d >= best[max - 1]!.d) continue;
    let i = best.length;
    while (i > 0 && best[i - 1]!.d > x.d) i--;
    best.splice(i, 0, x);
    if (best.length > max) best.pop();
  }
  return best.map((x) => x.t);
}
