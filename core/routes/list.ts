// The Routes layer's list (Kaden's concept D, Dec 12 2026): the named trails
// from the trails file (tools/lib/trails.mjs), searched by name, kept to the
// map's area when nothing is typed, filtered by length, climb and activity,
// closest to the middle of the map first. No UI here.
import { metres, type LngLat } from './join';
import type { DestKind } from './hikes';
import { LOOP_M, type Place, type Shape } from './route';

export interface TrailEntry {
  id: number;
  name: string;
  /** The trail's own length, end to end, metres. */
  m: number;
  /** A campsite within 150 m of it. */
  camp: boolean;
  line: LngLat[];
  bbox: [number, number, number, number];
  shape: Shape;
  /** A hike to a place over one or more trails (core/routes/hikes.ts): the place's kind; null for a single trail. */
  place: DestKind | null;
  /** The trails a hike follows, in order; empty for a single trail. */
  via: string[];
}

/** The trails file as the app reads it. */
export interface TrailsFile {
  version: 1;
  trails: [name: string, m: number, flags: number, flat: number[]][];
  hikes?: [name: string, m: number, kind: DestKind, via: string[], flat: number[]][];
  places?: [name: string, kind: DestKind, lng: number, lat: number][];
  /** Logical starts (car parks, trailheads, lodges, ski areas, campsites, trail ends at roads), flat lng, lat pairs. */
  starts?: number[];
}

/** The starts in the trails file, as points. */
export function parseStarts(file: TrailsFile): LngLat[] {
  const out: LngLat[] = [];
  const f = file.starts ?? [];
  for (let i = 0; i + 1 < f.length; i += 2) out.push([f[i]!, f[i + 1]!]);
  return out;
}

/** The named places in the trails file, as key points can use them. */
export function parsePlaces(file: TrailsFile): Place[] {
  return (file.places ?? []).map(([name, kind, lng, lat]) => ({ name, kind, lng, lat }));
}

function lineOf(flat: readonly number[]) {
  const line: LngLat[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) line.push([flat[i]!, flat[i + 1]!]);
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of line) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { line, bbox: [w, s, e, n] as [number, number, number, number] };
}

/** Trails first, then hikes; an entry's id is its place in the list. */
export function parseTrails(file: TrailsFile): TrailEntry[] {
  const trails = file.trails.map(([name, m, flags, flat], id): TrailEntry => {
    const { line, bbox } = lineOf(flat);
    const loop = line.length > 2 && metres(line[0]!, line[line.length - 1]!) <= LOOP_M;
    return { id, name, m, camp: (flags & 1) === 1, line, bbox, shape: loop ? 'loop' : 'out-and-back', place: null, via: [] };
  });
  const hikes = (file.hikes ?? []).map(([name, m, kind, via, flat], k): TrailEntry => {
    const { line, bbox } = lineOf(flat);
    return { id: trails.length + k, name, m, camp: kind === 'camp', line, bbox, shape: 'out-and-back', place: kind, via };
  });
  return [...trails, ...hikes];
}

/** The whole trip's length: out and back is twice the trail. */
export const tripMetres = (t: TrailEntry): number => (t.shape === 'out-and-back' ? 2 * t.m : t.m);

/** Where a hike goes, as far as the map's trail data tells: to a peak, to a lake, or past a campsite or hut to stay at. */
export type ActivityFilter = 'any' | 'peak' | 'lake' | 'camp';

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

export const ACTIVITIES: [ActivityFilter, string][] = [['any', 'Anywhere'], ['peak', 'A peak'], ['lake', 'A lake'], ['camp', 'A camp']];

/** Words to compare names by: lower case, accents and punctuation left out. */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word typed starts a word of the name ("gar lake" finds Garibaldi Lake Trail). */
export function nameMatches(query: string, name: string): boolean {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const have = fold(name).split(' ');
  return words.every((w) => have.some((h) => h.startsWith(w)));
}

/**
 * City streets with a walking or cycling lane are in the map's data as trails. They are not offered as hikes
 * (Kaden, Dec 24 2026: "cities need to be improved"); typing the name still finds one.
 */
const STREET = /\b(Street|Avenue|Boulevard|Bikeway|Bike Route|Viaduct|Highway|Mall|Crescent|Drive)$/;
export const isStreet = (t: Pick<TrailEntry, 'name' | 'place'>): boolean => !t.place && STREET.test(t.name);

/** How far the trail's nearest point is from a place, metres. */
export function distanceTo(t: TrailEntry, p: LngLat): number {
  let best = Infinity;
  for (const q of t.line) best = Math.min(best, metres(q, p));
  return best;
}

const touches = (a: TrailEntry['bbox'], b: TrailEntry['bbox']) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export interface ListAsk {
  query: string;
  /** The map's area: the list's trails when nothing is typed. */
  view: [number, number, number, number];
  centre: LngLat;
  length: Range;
  gain: Range;
  activity: ActivityFilter;
  /** A trail's climb for the whole trip once its heights have been read, else undefined. */
  climbOf: (t: TrailEntry) => number | undefined;
}

/**
 * The list: typed words search every trail and hike, otherwise those in the
 * map's area; then the filters; hikes to a place first (they are what most
 * people look for), then single trails, each closest first. A climb filter
 * keeps only those whose climb is known.
 */
export function listTrails(all: readonly TrailEntry[], ask: ListAsk, max = 50): TrailEntry[] {
  const typed = fold(ask.query).length > 0;
  const kept = all.filter((t) => {
    if (typed ? !nameMatches(ask.query, t.name) : isStreet(t) || !touches(t.bbox, ask.view)) return false;
    const trip = tripMetres(t);
    if (trip < ask.length[0] || trip > ask.length[1]) return false;
    if (ask.activity === 'camp' ? !t.camp && t.place !== 'hut' : ask.activity !== 'any' && t.place !== ask.activity) return false;
    if (!isAny(ask.gain)) {
      const up = ask.climbOf(t);
      if (up === undefined || up < ask.gain[0] || up > ask.gain[1]) return false;
    }
    return true;
  });
  return kept
    .map((t) => ({ t, d: distanceTo(t, ask.centre) }))
    .sort((a, b) => (a.t.place ? 0 : 1) - (b.t.place ? 0 : 1) || a.d - b.d)
    .slice(0, max)
    .map((x) => x.t);
}
