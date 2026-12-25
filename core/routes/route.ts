// A route's numbers (Routes layer, Dec 12 2026): its distance, climb and descent,
// the time it takes at a pace, the arrival time at each point along it, and the
// key points the card names (start, places on the way, turnaround, end).
// No UI here: app/routes draws it.
import { lineLength, metres, type LngLat } from './join.ts';
import type { Ground } from './ground';

export type Activity = 'hike' | 'ski';
export type Pace = 'relaxed' | 'moderate' | 'fast';

/** How much longer or shorter each pace takes than the standard rule (Kaden, Dec 11 mockup E). */
export const PACE_FACTOR: Record<Pace, number> = { relaxed: 1.25, moderate: 1, fast: 0.8 };
export const PACE_LABEL: Record<Pace, string> = { relaxed: 'Relaxed', moderate: 'Moderate', fast: 'Fast' };

/** How each activity's time is worked out, for the card's note. */
export const METHOD: Record<Activity, string> = {
  hike: 'Tobler’s hiking function (6 km/h × e^(−3.5 × |slope + 0.05|), about 5 km/h on the flat)',
  ski: 'the Munter method (4 units/h up, 10 down; 1 unit = 1 km or 100 m of climb)',
};

/** Tobler's hiking function: walking speed on a trail in km/h for a slope (rise over run, uphill positive). Tobler 1993. */
export const toblerKmh = (slope: number): number => 6 * Math.exp(-3.5 * Math.abs(slope + 0.05));

/**
 * Hours for one leg at the standard pace. Hiking: Tobler's hiking function on
 * the leg's slope (Kaden, Dec 15 2026, Round 9: it replaced 4 km/h plus 1 h
 * per 600 m up, which ignores that steep descents are slow too). Ski touring:
 * Munter.
 */
export function legHours(activity: Activity, km: number, up: number, down: number): number {
  if (activity === 'ski') return up > 0 ? (km + up / 100) / 4 : (km + down / 100) / 10;
  if (km <= 0) return 0;
  return km / toblerKmh((up - down) / (km * 1000));
}

export interface Sample {
  lng: number;
  lat: number;
  /** Distance from the start, metres. */
  d: number;
  /** Ground height, metres (smoothed). */
  e: number;
  /** The ground's steepness there, degrees (the terrain's slope, not the trail's). */
  s: number;
}

/** What is known of the ground at each of `resample`'s points: how it was measured, and what to take off for trees (ground.ts). */
export interface Measured { kinds: readonly Ground[]; trees: readonly number[] }

/** A route's heights are read this far apart. */
export const ROUTE_STEP_M = 10;

/** Points every `stepM` metres along a line (at most `max` of them), ends included. */
export function resample(line: readonly LngLat[], stepM = 20, max = 2000): { lng: number; lat: number; d: number }[] {
  const total = lineLength(line);
  if (line.length < 2 || total === 0) return line.slice(0, 1).map(([lng, lat]) => ({ lng, lat, d: 0 }));
  const step = Math.max(stepM, total / (max - 1));
  const out: { lng: number; lat: number; d: number }[] = [];
  let seg = 0, segStart = 0, segLen = metres(line[0]!, line[1]!);
  // The last step takes in what is left over: a step of a few centimetres would read as a cliff.
  const n = Math.max(1, Math.ceil(total / step - 0.25));
  for (let k = 0; k <= n; k++) {
    const d = k === n ? total : k * step;
    while (seg < line.length - 2 && segStart + segLen < d) { segStart += segLen; seg++; segLen = metres(line[seg]!, line[seg + 1]!); }
    const u = segLen ? Math.min(1, Math.max(0, (d - segStart) / segLen)) : 0;
    const a = line[seg]!, b = line[seg + 1]!;
    out.push({ lng: a[0] + (b[0] - a[0]) * u, lat: a[1] + (b[1] - a[1]) * u, d });
  }
  return out;
}

/** The ground's slope at a point in degrees, from heights `stepM` metres to each side. */
export function slopeAt(heightAt: (lng: number, lat: number) => number, lng: number, lat: number, stepM = 30): number {
  const dLat = stepM / 111_320;
  const dLng = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const dx = (heightAt(lng + dLng, lat) - heightAt(lng - dLng, lat)) / (2 * stepM);
  const dy = (heightAt(lng, lat + dLat) - heightAt(lng, lat - dLat)) / (2 * stepM);
  return (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
}

/** Heights smoothed over about `windowM` metres, so the terrain's pixel noise is not counted as climb. */
export function smooth(heights: readonly number[], spacingM: number, windowM = 100): number[] {
  const half = Math.max(0, Math.round(windowM / Math.max(1, spacingM) / 2));
  return heights.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(heights.length - 1, i + half); j++) { s += heights[j]!; n++; }
    return s / n;
  });
}

/**
 * The route's own steepness at each sample, percent (rise over run, up or
 * down alike), measured over about `windowM` metres so the terrain's pixel
 * noise does not show (Kaden, Dec 13: the graph shows the slope).
 */
export function grades(s: readonly Sample[], windowM = 100): number[] {
  return s.map((_, i) => {
    let a = i, b = i;
    while (a > 0 && s[i]!.d - s[a]!.d < windowM / 2) a--;
    while (b < s.length - 1 && s[b]!.d - s[i]!.d < windowM / 2) b++;
    const run = s[b]!.d - s[a]!.d;
    return run > 0 ? (Math.abs(s[b]!.e - s[a]!.e) / run) * 100 : 0;
  });
}

export interface Totals { m: number; up: number; down: number; hi: number; lo: number }

export function totals(s: readonly Sample[]): Totals {
  let up = 0, down = 0, hi = -Infinity, lo = Infinity;
  for (let i = 0; i < s.length; i++) {
    const e = s[i]!.e;
    hi = Math.max(hi, e); lo = Math.min(lo, e);
    if (i) { const de = e - s[i - 1]!.e; if (de > 0) up += de; else down -= de; }
  }
  return { m: s.length ? s[s.length - 1]!.d : 0, up, down, hi, lo };
}

/** Hours from the start to reach each sample, at a pace. */
export function hoursAlong(s: readonly Sample[], activity: Activity, pace: Pace): number[] {
  const out = [0];
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!, b = s[i]!;
    const de = b.e - a.e;
    out.push(out[i - 1]! + legHours(activity, (b.d - a.d) / 1000, Math.max(0, de), Math.max(0, -de)) * PACE_FACTOR[pace]);
  }
  return out;
}

/**
 * A trail from end to end becomes a route. A trail whose ends meet is a loop;
 * otherwise it is walked out and back. A route drawn by hand goes as drawn:
 * a loop if it comes back to its start, otherwise one way.
 */
export type Shape = 'loop' | 'out-and-back' | 'one-way';
/** Ends closer than this are a loop. */
export const LOOP_M = 150;

export function shapeOf(line: readonly LngLat[]): Shape {
  return line.length > 2 && metres(line[0]!, line[line.length - 1]!) <= LOOP_M ? 'loop' : 'out-and-back';
}

/**
 * `force` picks the shape (Kaden, Dec 13: a route can be out and back, one
 * way or a loop); a loop's line must already come back to its start.
 * The trail as walked: started from its lower end (trailheads are usually low),
 * or from its first point when that is known to be the trailhead (`fromStart`,
 * a hike to a place), and for an out-and-back, the way back too. `heightAt`
 * reads the ground.
 *
 * Heights are averaged over 100 m of trail, but on ground surveyed in detail
 * only with the points either side (30 m; Kaden, Dec 23 2026: "Okay start to
 * implement"): there 100 m hid short steep pitches (26° at the steepest
 * instead of 32°). Coarser ground keeps the 100 m: its own errors along a
 * switchback otherwise count as climb (the trail to Garibaldi Lake, about
 * 820 m up, came out at 1,080 m).
 */
export function routeSamples(line: readonly LngLat[], heightAt: (lng: number, lat: number) => number, stepM = ROUTE_STEP_M, asDrawn = false, fromStart = false, force?: Shape, measured?: Measured): { samples: Sample[]; shape: Shape; turn: number } {
  const shape: Shape = force ?? (asDrawn && shapeOf(line) !== 'loop' ? 'one-way' : shapeOf(line));
  const pts = resample(line, stepM);
  const spacing = pts.length > 1 ? pts[1]!.d - pts[0]!.d : stepM;
  const read = pts.map((p, i) => heightAt(p.lng, p.lat) - (measured?.trees[i] ?? 0));
  let e = smooth(read, spacing);
  if (measured) {
    const near = smooth(read, spacing, 2 * spacing);
    e = e.map((h, i) => (measured.kinds[i] === 'scan' ? near[i]! : h));
  }
  let out = pts;
  // A trail (not drawn, no known trailhead) is walked from its lower end, out and back or one way.
  if (shape !== 'loop' && !asDrawn && !fromStart && e.length > 1 && e[e.length - 1]! < e[0]!) {
    const total = pts[pts.length - 1]!.d;
    out = pts.map((p) => ({ ...p })).reverse().map((p) => ({ ...p, d: total - p.d }));
    e = e.slice().reverse();
  }
  const there: Sample[] = out.map((p, i) => ({ ...p, e: e[i]!, s: slopeAt(heightAt, p.lng, p.lat) }));
  if (shape !== 'out-and-back') return { samples: there, shape, turn: -1 };
  const total = there[there.length - 1]!.d;
  const back = there.slice(0, -1).reverse().map((p) => ({ ...p, d: 2 * total - p.d }));
  return { samples: [...there, ...back], shape, turn: there.length - 1 };
}

export interface Place { name: string; kind: 'peak' | 'hut' | 'camp' | 'lake' | 'sight' | 'trailhead' | 'water'; lng: number; lat: number }
export interface KeyPoint { n: number; i: number; name: string; kind: 'start' | 'end' | 'turn' | 'high' | 'low' | Place['kind'] }

/** The kinds of point the card can mark, each switched on or off on the card (Kaden, Dec 12). */
export type PointKind = Place['kind'] | 'high' | 'low';
export const POINT_KINDS: readonly PointKind[] = ['peak', 'camp', 'water', 'hut', 'lake', 'sight', 'trailhead', 'high', 'low'];
export const POINT_LABEL: Record<PointKind, string> = {
  peak: 'Peaks', camp: 'Campsites', water: 'Water', hut: 'Huts', lake: 'Lakes', sight: 'Falls, passes and views', trailhead: 'Trailheads', high: 'Highest point', low: 'Lowest point',
};
/** On until switched off: every kind but the lowest point (on most trails, the start). */
export const POINTS_ON: readonly PointKind[] = ['peak', 'camp', 'water', 'hut', 'lake', 'sight', 'trailhead', 'high'];

/** Places this close to the route are on it. */
export const NEAR_M = 150;
/** A water source this close is on the way (a stream crossed is on the route itself). */
export const WATER_NEAR_M = 60;
/** A lake is named at its middle: one whose middle is this close is passed. */
export const LAKE_NEAR_M = 400;
/** At most this many named places between the start and the end. */
export const MAX_PLACES = 6;
/** Key points closer than this along the route are one. */
const SAME_M = 200;

/**
 * Where a line crosses streams and rivers: one water point per crossing, named
 * after the stream when the map names it, crossings closer than SAME_M along
 * each other kept once.
 */
export function streamCrossings(line: readonly LngLat[], streams: readonly { name: string; line: readonly LngLat[] }[]): Place[] {
  const out: Place[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [px, py] = line[i]!, [qx, qy] = line[i + 1]!;
    const minX = Math.min(px, qx), maxX = Math.max(px, qx), minY = Math.min(py, qy), maxY = Math.max(py, qy);
    for (const st of streams) {
      const l = st.line;
      for (let j = 0; j + 1 < l.length; j++) {
        const [rx, ry] = l[j]!, [sx, sy] = l[j + 1]!;
        if (Math.max(rx, sx) < minX || Math.min(rx, sx) > maxX || Math.max(ry, sy) < minY || Math.min(ry, sy) > maxY) continue;
        const d = (qx - px) * (sy - ry) - (qy - py) * (sx - rx);
        if (!d) continue;
        const t = ((rx - px) * (sy - ry) - (ry - py) * (sx - rx)) / d;
        const u = ((rx - px) * (qy - py) - (ry - py) * (qx - px)) / d;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const at: LngLat = [px + (qx - px) * t, py + (qy - py) * t];
        if (out.some((o) => metres([o.lng, o.lat], at) < SAME_M)) continue;
        out.push({ name: st.name || 'Stream crossing', kind: 'water', lng: at[0], lat: at[1] });
      }
    }
  }
  return out;
}

/**
 * The points the card gives arrival times for, in order along the route: the
 * start, named places the route passes (on the way out), the turnaround (or
 * the high point of a loop), and the end.
 */
export function keyPoints(s: readonly Sample[], shape: Shape, turn: number, places: readonly Place[], show: ReadonlySet<PointKind> = new Set(POINTS_ON)): KeyPoint[] {
  if (!s.length) return [];
  const last = s.length - 1;
  const outEnd = shape === 'out-and-back' ? turn : last;
  const found: { i: number; name: string; kind: Place['kind']; d: number }[] = [];
  // Flat distances are close enough over a few hundred metres, and quick for a lake's many outline points.
  const kx = 111_320 * Math.cos((s[0]!.lat * Math.PI) / 180), ky = 111_320;
  let w = Infinity, e = -Infinity, so = Infinity, n = -Infinity;
  for (const x of s) { w = Math.min(w, x.lng); e = Math.max(e, x.lng); so = Math.min(so, x.lat); n = Math.max(n, x.lat); }
  const padX = LAKE_NEAR_M / kx, padY = LAKE_NEAR_M / ky;
  for (const p of places) {
    if (!show.has(p.kind)) continue;
    if (p.lng < w - padX || p.lng > e + padX || p.lat < so - padY || p.lat > n + padY) continue;
    let best = -1, bd = Infinity;
    for (let i = 0; i <= outEnd; i++) {
      const d = Math.hypot((s[i]!.lng - p.lng) * kx, (s[i]!.lat - p.lat) * ky);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0 || bd > (p.kind === 'lake' ? LAKE_NEAR_M : p.kind === 'water' ? WATER_NEAR_M : NEAR_M)) continue;
    // A name seen twice (a lake's outline gives many points): the nearest counts.
    const same = found.findIndex((f) => f.name === p.name);
    if (same < 0) found.push({ i: best, name: p.name, kind: p.kind, d: bd });
    else if (bd < found[same]!.d) found[same] = { i: best, name: p.name, kind: p.kind, d: bd };
  }
  const chosen = found.sort((a, b) => a.d - b.d).slice(0, MAX_PLACES);
  const pts: Omit<KeyPoint, 'n'>[] = [{ i: 0, name: 'Start', kind: 'start' }];
  // A place right at the start or the end is that point's name instead.
  for (const c of chosen) {
    // (A stream crossing never names the start: it is a point on the way, not a place to set off from.)
    if (s[c.i]!.d < 100) { if (c.kind !== 'water') pts[0] = { ...pts[0]!, name: c.name }; continue; }
    pts.push({ i: c.i, name: c.name, kind: c.kind });
  }
  const far = shape === 'out-and-back' ? turn : s.reduce((b, x, i) => (x.e > s[b]!.e ? i : b), 0);
  const farTaken = pts.some((p) => Math.abs(s[p.i]!.d - s[far]!.d) < SAME_M);
  if (!farTaken && far > 0 && far < last && (shape === 'out-and-back' || show.has('high'))) pts.push({ i: far, name: shape === 'out-and-back' ? 'Turnaround' : 'Highest point', kind: shape === 'out-and-back' ? 'turn' : 'high' });
  else if (shape === 'out-and-back') {
    // The place at the far end is the turnaround.
    const at = pts.find((p) => Math.abs(s[p.i]!.d - s[far]!.d) < SAME_M);
    if (at && at.kind !== 'start') at.i = far;
  }
  // The highest and lowest points, when asked for and not already a key point.
  const near = (i: number) => pts.some((p) => Math.abs(s[p.i]!.d - s[i]!.d) < SAME_M) || s[i]!.d < SAME_M || s[last]!.d - s[i]!.d < SAME_M;
  const hiI = s.reduce((b, x, i) => (i <= outEnd && x.e > s[b]!.e ? i : b), 0);
  const loI = s.reduce((b, x, i) => (i <= outEnd && x.e < s[b]!.e ? i : b), 0);
  if (show.has('high') && !near(hiI)) pts.push({ i: hiI, name: 'Highest point', kind: 'high' });
  if (show.has('low') && !near(loI)) pts.push({ i: loI, name: 'Lowest point', kind: 'low' });
  pts.push({ i: last, name: shape === 'one-way' ? 'End' : 'Back at the start', kind: 'end' });
  return pts.sort((a, b) => a.i - b.i).map((p, k) => ({ ...p, n: k + 1 }));
}
