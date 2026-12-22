// Changing a route that is already made (Routes layer; Kaden, Dec 22 2026): the
// points a route goes through and the stretch of line into each of them, and
// what moving, adding, taking away or cutting back to a point does to them.
// How two points are joined (along trails, or straight) is the caller's.
// Nothing here changes what it is given, so each step can be undone.
import { closestOn, lineLength, metres, type LngLat } from './join';

export interface Stops {
  points: LngLat[];
  /** The line into each point from the one before it, without that one: legs[0] is the first point alone. */
  legs: LngLat[][];
}

/** Joins two points: the whole line from `a` to `b`, both included. */
export type Join = (a: LngLat, b: LngLat) => LngLat[];

export const lineOf = (s: Stops): LngLat[] => s.legs.flat();

/** A route that comes back to exactly its first point: that point is one, though it is first and last. */
export function isClosed(s: Stops): boolean {
  const a = s.points[0], b = s.points[s.points.length - 1];
  return s.points.length > 2 && a![0] === b![0] && a![1] === b![1];
}

/** A point about every this many metres of a picked trail, so a change to one leaves the rest of the route alone. */
const EVERY_M = 1500;
const MOST_BETWEEN = 6;

/** A finished line given points to take hold of: its ends, and a few evenly along it. The line itself stays exactly as it was. */
export function stopsAlong(line: readonly LngLat[]): Stops {
  const total = lineLength(line);
  const between = Math.min(MOST_BETWEEN, Math.max(1, Math.floor(total / EVERY_M)));
  const points: LngLat[] = [line[0]!];
  const legs: LngLat[][] = [[line[0]!]];
  let leg: LngLat[] = [], walked = 0, next = 1;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const m = metres(a, b);
    while (next <= between && m > 0 && walked + m >= (total * next) / (between + 1)) {
      const u = ((total * next) / (between + 1) - walked) / m;
      const p: LngLat = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      leg.push(p);
      points.push(p);
      legs.push(leg);
      leg = [];
      next++;
    }
    walked += m;
    leg.push(b);
  }
  points.push(line[line.length - 1]!);
  legs.push(leg);
  return { points, legs };
}

const into = (join: Join, a: LngLat, b: LngLat) => join(a, b).slice(1);

export function addedAtEnd(s: Stops, p: LngLat, join: Join): Stops {
  const last = s.points[s.points.length - 1];
  return { points: [...s.points, p], legs: [...s.legs, last ? into(join, last, p) : [p]] };
}

/** Point `i` put somewhere else, and only the stretches on each side of it made again. */
export function moved(s: Stops, i: number, p: LngLat, join: Join): Stops {
  const end = s.points.length - 1;
  const closed = isClosed(s) && (i === 0 || i === end);
  const points = s.points.map((q, k) => (k === i || (closed && (k === 0 || k === end)) ? p : q));
  const legs = s.legs.map((l, k) => {
    if (points[k] === s.points[k] && (k === 0 || points[k - 1] === s.points[k - 1])) return l;
    return k === 0 ? [points[0]!] : into(join, points[k - 1]!, points[k]!);
  });
  return { points, legs };
}

/** Point `i` taken away: an end is cut off with its stretch, a point between is passed by. A loop's first point taken away opens the loop. */
export function removed(s: Stops, i: number, join: Join): Stops {
  const end = s.points.length - 1;
  if (i === end || (i === 0 && isClosed(s))) return { points: s.points.slice(0, -1), legs: s.legs.slice(0, -1) };
  if (i === 0) return { points: s.points.slice(1), legs: [[s.points[1]!], ...s.legs.slice(2)] };
  return {
    points: s.points.filter((_, k) => k !== i),
    legs: [...s.legs.slice(0, i), into(join, s.points[i - 1]!, s.points[i + 1]!), ...s.legs.slice(i + 2)],
  };
}

export interface Spot { at: LngLat; m: number; /** The stretch it is on: into point `leg`. */ leg: number; /** The piece of that stretch. */ seg: number }

/** Each stretch with the point it leaves from, so its first piece is there too. */
const wholeLeg = (s: Stops, k: number): LngLat[] => [s.points[k - 1]!, ...s.legs[k]!];

/** The spot on the route closest to `p`. Where the route passes the same spot twice: the first time, or the last with `latest`. */
export function spotOn(s: Stops, p: LngLat, latest = false): Spot | null {
  let best: Spot | null = null;
  for (let k = 1; k < s.points.length; k++) {
    const c = closestOn([wholeLeg(s, k)], p);
    if (c && (!best || c.m < best.m - 1 || (latest && c.m < best.m + 1))) best = { at: c.at, m: c.m, leg: k, seg: c.seg };
  }
  return best;
}

/** A point added on the route at a spot; the line does not change. */
export function insertedAt(s: Stops, spot: Spot): Stops {
  const whole = wholeLeg(s, spot.leg);
  return {
    points: [...s.points.slice(0, spot.leg), spot.at, ...s.points.slice(spot.leg)],
    legs: [...s.legs.slice(0, spot.leg), [...whole.slice(1, spot.seg + 1), spot.at], whole.slice(spot.seg + 1), ...s.legs.slice(spot.leg + 1)],
  };
}

/** A new end this close along the route to the point next to it takes that point's place, so the two do not sit on top of each other. */
const CROWDED_M = 200;

/** The route cut back so that it ends (or starts) at a spot on itself. */
export function cutTo(s: Stops, spot: Spot, end: 'start' | 'end'): Stops {
  const t = insertedAt(s, spot), k = spot.leg;
  const next = end === 'end' ? k : k + 1;
  const crowded = lineLength([t.points[next - 1]!, ...t.legs[next]!]) < CROWDED_M;
  if (end === 'end') {
    const points = t.points.slice(0, k + 1), legs = t.legs.slice(0, k + 1);
    if (!crowded || k < 2) return { points, legs };
    return { points: [...points.slice(0, -2), spot.at], legs: [...legs.slice(0, -2), [...legs[k - 1]!, ...legs[k]!]] };
  }
  const points = t.points.slice(k), legs = [[spot.at], ...t.legs.slice(k + 1)];
  if (!crowded || points.length < 3) return { points, legs };
  return { points: [spot.at, ...points.slice(2)], legs: [legs[0]!, [...legs[1]!, ...legs[2]!], ...legs.slice(3)] };
}
