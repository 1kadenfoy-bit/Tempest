// Hikes to a place over several trails (Routes layer, Kaden Dec 12 2026: "most
// hikes use multiple trails named different things"). The base map has no list
// of hikes, so they are worked out: for each named place a hiker walks to (a
// peak, lake, hut or campsite near the trails), the shortest way along the
// trails from the nearest trailhead, named after the place, with the trails it
// follows ("via Taylor Meadows Trail, Black Tusk Trail"). Built once with the
// trails file (tools/lib/trails.mjs). No UI here.
import { lineLength, metres, networkOf, shortestFrom, type LngLat } from './join.ts';

export interface NamedLine { name: string; line: readonly LngLat[] }
export type DestKind = 'peak' | 'lake' | 'hut' | 'camp';
/** `shore`: a lake's outline, when known; the hike ends where the trails first reach it. */
export interface Dest { name: string; kind: DestKind; at: LngLat; shore?: readonly LngLat[] }
export interface Hike { name: string; kind: DestKind; line: LngLat[]; m: number; via: string[] }

/** How close to the trails each kind of place must be: a lake is named at its middle. */
export const DEST_NEAR_M: Record<DestKind, number> = { peak: 150, lake: 400, hut: 150, camp: 150 };
/** Trails this close to a lake's shore reach it. */
export const SHORE_NEAR_M = 100;
/** A start this close to the trails is on them. */
const START_NEAR_M = 40;
/** Hikes shorter or longer than these (one way) are left out: a place beside a road, or a multi-day traverse. */
export const HIKE_MIN_M = 1000;
export const HIKE_MAX_M = 25_000;

/** Points by grid cell, for "which of these is near" without comparing every pair. */
export class Grid {
  private cells = new Map<string, number[]>();
  private pts: readonly LngLat[];
  private cell: number;
  constructor(pts: readonly LngLat[], cell: number) {
    this.pts = pts;
    this.cell = cell;
    pts.forEach((p, i) => {
      const key = this.key(p[0], p[1]);
      const list = this.cells.get(key);
      if (list) list.push(i); else this.cells.set(key, [i]);
    });
  }
  private key(x: number, y: number) { return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`; }
  /** The nearest point within `m` metres, or -1. */
  nearest(p: LngLat, m: number): number {
    const reach = Math.ceil(m / 111_320 / this.cell / Math.max(0.3, Math.cos((p[1] * Math.PI) / 180)));
    const cx = Math.floor(p[0] / this.cell), cy = Math.floor(p[1] / this.cell);
    let best = -1, bd = m;
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const i of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const d = metres(this.pts[i]!, p);
          if (d <= bd) { bd = d; best = i; }
        }
      }
    }
    return best;
  }
}

/** A line with points added so none are more than `stepM` metres apart. */
function densify(line: readonly LngLat[], stepM: number): LngLat[] {
  const out: LngLat[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[i]!, b = line[i + 1];
    out.push(a);
    if (!b) continue;
    const k = Math.floor(metres(a, b) / stepM);
    for (let j = 1; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  return out;
}

/**
 * The trails a way follows, in order: the named trail closest to each point
 * along it (every 100 m), each name once, names seen only once along the way
 * (a junction brushed past) left out.
 */
export function trailsAlong(way: readonly LngLat[], named: readonly NamedLine[]): string[] {
  const pts: LngLat[] = [];
  const owner: string[] = [];
  // Each trail as points about every 20 m, so a long straight stretch is found too.
  for (const n of named) {
    for (let i = 0; i < n.line.length; i++) {
      const a = n.line[i]!;
      pts.push(a); owner.push(n.name);
      const b = n.line[i + 1];
      if (!b) continue;
      const k = Math.floor(metres(a, b) / 20);
      for (let j = 1; j < k; j++) { pts.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); owner.push(n.name); }
    }
  }
  const grid = new Grid(pts, 0.002);
  const seen: string[] = [];
  const count = new Map<string, number>();
  const along: LngLat[] = [];
  for (let i = 0; i < way.length; i++) {
    const a = way[i]!, b = way[i + 1];
    along.push(a);
    if (!b) continue;
    const k = Math.floor(metres(a, b) / 100);
    for (let j = 1; j < k; j++) along.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  let walked = 0, next = 0;
  for (let i = 0; i < along.length; i++) {
    if (i) walked += metres(along[i - 1]!, along[i]!);
    if (walked < next && i !== along.length - 1) continue;
    next = walked + 100;
    const k = grid.nearest(along[i]!, 30);
    if (k < 0) continue;
    const name = owner[k]!;
    count.set(name, (count.get(name) ?? 0) + 1);
    if (!seen.includes(name)) seen.push(name);
  }
  return seen.filter((n) => (count.get(n) ?? 0) > 1 || seen.length === 1);
}

/**
 * A hike to each place that the trails reach: the shortest way from any start
 * (trailheads: where trails meet roads, and car parks by the trails) to the
 * trail point nearest the place.
 */
export function hikesTo(paths: readonly (readonly LngLat[])[], named: readonly NamedLine[], starts: readonly LngLat[], dests: readonly Dest[]): Hike[] {
  const net = networkOf(paths);
  if (!net.pts.length) return [];
  const grid = new Grid(net.pts, 0.002);
  const from = [...new Set(starts.map((s) => grid.nearest(s, START_NEAR_M)).filter((i) => i >= 0))];
  if (!from.length) return [];
  const { dist, prev } = shortestFrom(net, from);
  const out: Hike[] = [];
  const taken = new Set<string>();
  for (const d of dests) {
    let end = grid.nearest(d.at, DEST_NEAR_M[d.kind]);
    // A lake: the first spot on its shore the trails reach, when that is nearer than its middle.
    for (const p of densify(d.shore ?? [], 25)) {
      const n = grid.nearest(p, SHORE_NEAR_M);
      if (n >= 0 && (end < 0 || dist[n]! < dist[end]!)) end = n;
    }
    if (end < 0 || dist[end] === Infinity || dist[end]! < HIKE_MIN_M || dist[end]! > HIKE_MAX_M) continue;
    // The same place twice (its label in two tiles): kept once. Two places of one name far apart are two hikes.
    const key = `${d.kind}|${d.name}|${d.at[0].toFixed(2)}|${d.at[1].toFixed(2)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    const line: LngLat[] = [];
    for (let i = end; i >= 0; i = prev[i]!) line.push(net.pts[i]!);
    line.reverse();
    out.push({ name: d.name, kind: d.kind, line, m: lineLength(line), via: trailsAlong(line, named) });
  }
  return out;
}
