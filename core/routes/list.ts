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

export type LengthFilter = 'any' | 'l5' | 'l10' | 'l15' | 'l99';
export type GainFilter = 'any' | 'g500' | 'g1000' | 'g1500' | 'g99';
/** Skiing and paddling are not in the map's trail data, so only these can be told apart (Dec 12). */
export type ActivityFilter = 'any' | 'hike' | 'camp';

/** Concept D's choices: [id, label, from, to] in metres of trip or of climb. */
export const LENGTHS: [LengthFilter, string, number, number][] = [
  ['any', 'Any length', 0, Infinity], ['l5', 'Under 5 km', 0, 5000], ['l10', '5 to 10 km', 5000, 10_000], ['l15', '10 to 15 km', 10_000, 15_000], ['l99', '15 km or more', 15_000, Infinity],
];
export const GAINS: [GainFilter, string, number, number][] = [
  ['any', 'Any climb', 0, Infinity], ['g500', 'Under 500 m', 0, 500], ['g1000', '500 to 1,000 m', 500, 1000], ['g1500', '1,000 to 1,500 m', 1000, 1500], ['g99', '1,500 m or more', 1500, Infinity],
];
export const ACTIVITIES: [ActivityFilter, string][] = [['any', 'All activities'], ['hike', 'Hiking'], ['camp', 'Camping']];

/** Words to compare names by: lower case, accents and punctuation left out. */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word typed starts a word of the name ("gar lake" finds Garibaldi Lake Trail). */
export function nameMatches(query: string, name: string): boolean {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const have = fold(name).split(' ');
  return words.every((w) => have.some((h) => h.startsWith(w)));
}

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
  length: LengthFilter;
  gain: GainFilter;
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
  const l = LENGTHS.find((x) => x[0] === ask.length)!;
  const g = GAINS.find((x) => x[0] === ask.gain)!;
  const typed = fold(ask.query).length > 0;
  const kept = all.filter((t) => {
    if (typed ? !nameMatches(ask.query, t.name) : !touches(t.bbox, ask.view)) return false;
    const trip = tripMetres(t);
    if (trip < l[2] || trip >= l[3]) return false;
    if (ask.activity === 'camp' && !t.camp) return false;
    if (ask.gain !== 'any') {
      const up = ask.climbOf(t);
      if (up === undefined || up < g[2] || up >= g[3]) return false;
    }
    return true;
  });
  return kept
    .map((t) => ({ t, d: distanceTo(t, ask.centre) }))
    .sort((a, b) => (a.t.place ? 0 : 1) - (b.t.place ? 0 : 1) || a.d - b.d)
    .slice(0, max)
    .map((x) => x.t);
}
