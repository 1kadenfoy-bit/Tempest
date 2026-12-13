// Joining a trail from the base map's pieces (Routes layer, Dec 12 2026).
//
// The base map cuts a trail at every tile edge, and each tile carries a little
// of its neighbours' ground as well, so one trail arrives as many overlapping
// lines. They are put back together as a network: points closer than a few
// metres are one point, and the trail is the longest way through the network
// from end to end (the network's longest shortest path). Side spurs left by
// the tile edges are shorter than that way, so they drop out.
export type LngLat = [lng: number, lat: number];

const R = 6_371_008.8;
const RAD = Math.PI / 180;

/** Distance in metres between two points on the Earth (haversine). */
export function metres(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Length of a line in metres. */
export function lineLength(line: readonly LngLat[]): number {
  let m = 0;
  for (let i = 1; i < line.length; i++) m += metres(line[i - 1]!, line[i]!);
  return m;
}

export interface Net { pts: LngLat[]; adj: Map<number, number>[] }

/** The lines as a network, with points closer than `snapM` metres merged. */
function network(lines: readonly (readonly LngLat[])[], snapM: number, crossings = false): Net {
  const pts: LngLat[] = [];
  const adj: Map<number, number>[] = [];
  const cells = new Map<string, number[]>();
  // Cells about snapM wide; a point looks in its cell and the eight around it.
  const latCell = snapM / 111_320;
  const cellOf = (p: LngLat) => {
    const lngCell = latCell / Math.max(0.05, Math.cos(p[1] * RAD));
    return [Math.floor(p[0] / lngCell), Math.floor(p[1] / latCell)] as const;
  };
  const nodeFor = (p: LngLat): number => {
    const [cx, cy] = cellOf(p);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of cells.get(`${cx + dx},${cy + dy}`) ?? []) if (metres(pts[i]!, p) <= snapM) return i;
      }
    }
    const i = pts.length;
    pts.push(p);
    adj.push(new Map());
    const key = `${cx},${cy}`;
    const list = cells.get(key);
    if (list) list.push(i); else cells.set(key, [i]);
    return i;
  };
  const link = (a: number, b: number) => {
    if (a === b) return;
    const d = metres(pts[a]!, pts[b]!);
    adj[a]!.set(b, Math.min(d, adj[a]!.get(b) ?? Infinity));
    adj[b]!.set(a, Math.min(d, adj[b]!.get(a) ?? Infinity));
  };
  for (const line of lines) {
    let prev = -1;
    for (const p of line) {
      const i = nodeFor(p);
      if (prev >= 0) link(prev, i);
      prev = i;
    }
  }
  // A piece cut at a tile's edge ends at a new point on the line, which the
  // neighbouring tile's piece passes without a point of its own there: such an
  // end is joined to the segment it lies on.
  const segs: [number, number][] = [];
  adj.forEach((m, a) => { for (const b of m.keys()) if (a < b) segs.push([a, b]); });
  const leaves = adj.map((m, i) => (m.size <= 1 ? i : -1)).filter((i) => i >= 0);
  // Segments by grid cell (about 55 m), so each end looks only at the segments near it.
  const CELL = 0.0005;
  const segCells = new Map<string, number[]>();
  segs.forEach(([a, b], k) => {
    const [ax, ay] = pts[a]!, [bx, by] = pts[b]!;
    for (let x = Math.floor(Math.min(ax, bx) / CELL) - 1; x <= Math.floor(Math.max(ax, bx) / CELL) + 1; x++) {
      for (let y = Math.floor(Math.min(ay, by) / CELL) - 1; y <= Math.floor(Math.max(ay, by) / CELL) + 1; y++) {
        const key = `${x},${y}`;
        const list = segCells.get(key);
        if (list) list.push(k); else segCells.set(key, [k]);
      }
    }
  });
  for (const c of leaves) {
    const p = pts[c]!;
    const kx = 111_320 * Math.cos(p[1] * RAD), ky = 111_320;
    for (const k of segCells.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`) ?? []) {
      const [a, b] = segs[k]!;
      if (a === c || b === c || adj[c]!.has(a) || adj[c]!.has(b)) continue;
      const ax = (pts[a]![0] - p[0]) * kx, ay = (pts[a]![1] - p[1]) * ky;
      const bx = (pts[b]![0] - p[0]) * kx, by = (pts[b]![1] - p[1]) * ky;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const u = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      if (Math.hypot(ax + u * dx, ay + u * dy) <= ON_SEGMENT_M) { link(c, a); link(c, b); }
    }
  }
  // A short stretch with no name (a bridge, often) leaves a gap between two
  // ends of the same trail: ends this close are joined across it.
  const leafCells = new Map<string, number[]>();
  const GAP_CELL = 0.001;
  for (const c of leaves) {
    const key = `${Math.floor(pts[c]![0] / GAP_CELL)},${Math.floor(pts[c]![1] / GAP_CELL)}`;
    const list = leafCells.get(key);
    if (list) list.push(c); else leafCells.set(key, [c]);
  }
  for (const c of leaves) {
    const cx = Math.floor(pts[c]![0] / GAP_CELL), cy = Math.floor(pts[c]![1] / GAP_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const o of leafCells.get(`${cx + dx},${cy + dy}`) ?? []) if (o > c && metres(pts[c]!, pts[o]!) <= GAP_M) link(c, o);
      }
    }
  }
  if (crossings) joinCrossings(pts, adj, link);
  return { pts, adj };
}

/**
 * Two trails that cross with no shared point (the map's simplified lines drop
 * the junction's point now and then) are joined where they cross: a new point
 * there, linked to both segments' ends. Segments are bucketed in a grid so
 * only near ones are compared.
 */
function joinCrossings(pts: LngLat[], adj: Map<number, number>[], link: (a: number, b: number) => void): void {
  const segs: [number, number][] = [];
  adj.forEach((m, a) => { for (const b of m.keys()) if (a < b) segs.push([a, b]); });
  if (!segs.length) return;
  const CELL = 0.0005;
  const grid = new Map<string, number[]>();
  segs.forEach(([a, b], k) => {
    const [ax, ay] = pts[a]!, [bx, by] = pts[b]!;
    for (let x = Math.floor(Math.min(ax, bx) / CELL); x <= Math.floor(Math.max(ax, bx) / CELL); x++) {
      for (let y = Math.floor(Math.min(ay, by) / CELL); y <= Math.floor(Math.max(ay, by) / CELL); y++) {
        const key = `${x},${y}`;
        const list = grid.get(key);
        if (list) list.push(k); else grid.set(key, [k]);
      }
    }
  });
  for (const [key, list] of grid) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const s1 = segs[list[i]!]!, s2 = segs[list[j]!]!;
        if (s1[0] === s2[0] || s1[0] === s2[1] || s1[1] === s2[0] || s1[1] === s2[1]) continue;
        const [px, py] = pts[s1[0]]!, [qx, qy] = pts[s1[1]]!, [rx, ry] = pts[s2[0]]!, [sx, sy] = pts[s2[1]]!;
        const d = (qx - px) * (sy - ry) - (qy - py) * (sx - rx);
        if (!d) continue;
        const t = ((rx - px) * (sy - ry) - (ry - py) * (sx - rx)) / d;
        const u = ((rx - px) * (qy - py) - (ry - py) * (qx - px)) / d;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        // Two segments share several cells: the crossing is joined in the cell it lies in only.
        const ix = px + (qx - px) * t, iy = py + (qy - py) * t;
        if (`${Math.floor(ix / CELL)},${Math.floor(iy / CELL)}` !== key) continue;
        const c = pts.length;
        pts.push([ix, iy]);
        adj.push(new Map());
        link(c, s1[0]); link(c, s1[1]); link(c, s2[0]); link(c, s2[1]);
      }
    }
  }
}

/** A piece's end this close to another piece's line lies on it. */
const ON_SEGMENT_M = 10;
/** Ends of the same trail this close are joined across a gap. */
const GAP_M = 40;

/** Shortest distances from one point over the network (Dijkstra with a small binary heap). */
function shortest(net: Net, from: number | readonly number[]): { dist: Float64Array; prev: Int32Array } {
  const n = net.pts.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => {
    heap.push([d, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (heap[up]![0] <= heap[k]![0]) break;
      [heap[up], heap[k]] = [heap[k]!, heap[up]!];
      k = up;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  };
  for (const f of typeof from === 'number' ? [from] : from) { dist[f] = 0; push(0, f); }
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]!) continue;
    for (const [j, w] of net.adj[i]!) {
      const nd = d + w;
      if (nd < dist[j]!) { dist[j] = nd; prev[j] = i; push(nd, j); }
    }
  }
  return { dist, prev };
}

/** The reached point farthest away. */
function farthest(dist: Float64Array): number {
  let best = -1;
  for (let i = 0; i < dist.length; i++) if (dist[i]! < Infinity && (best < 0 || dist[i]! > dist[best]!)) best = i;
  return best;
}

/**
 * One trail from its pieces: the longest way through the pieces joined to the
 * one nearest `near`, from end to end. Empty when there are no pieces.
 */
export function joinTrail(lines: readonly (readonly LngLat[])[], near: LngLat, snapM = 3): LngLat[] {
  const net = network(lines, snapM);
  if (!net.pts.length) return [];
  let start = 0;
  for (let i = 1; i < net.pts.length; i++) if (metres(net.pts[i]!, near) < metres(net.pts[start]!, near)) start = i;
  // The farthest point from anywhere on the trail is one of its ends; the farthest from that end is the other.
  const a = farthest(shortest(net, start).dist);
  const { dist, prev } = shortest(net, a);
  const b = farthest(dist);
  const out: LngLat[] = [];
  for (let i = b; i >= 0; i = prev[i]!) out.push(net.pts[i]!);
  return out;
}

/**
 * Every trail in a set of pieces: the pieces fall into groups that touch, and
 * each group gives its longest way from end to end (as joinTrail does for one).
 * Used to list a name's trails: two trails far apart can share a name.
 */
export function joinTrails(lines: readonly (readonly LngLat[])[], snapM = 3): LngLat[][] {
  const net = network(lines, snapM);
  const seen = new Uint8Array(net.pts.length);
  const out: LngLat[][] = [];
  for (let s = 0; s < net.pts.length; s++) {
    if (seen[s]) continue;
    const first = shortest(net, s);
    for (let i = 0; i < first.dist.length; i++) if (first.dist[i]! < Infinity) seen[i] = 1;
    const a = farthest(first.dist);
    const { dist, prev } = shortest(net, a);
    const b = farthest(dist);
    const line: LngLat[] = [];
    for (let i = b; i >= 0; i = prev[i]!) line.push(net.pts[i]!);
    if (line.length > 1) out.push(line);
  }
  return out;
}

/** A line with points closer than `tolM` metres to the straight between their neighbours left out (Douglas–Peucker). */
export function simplifyLine(line: readonly LngLat[], tolM: number): LngLat[] {
  if (line.length < 3) return line.slice();
  const kx = 111_320 * Math.cos(line[0]![1] * RAD), ky = 111_320;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const ax = line[i]![0] * kx, ay = line[i]![1] * ky, bx = line[j]![0] * kx, by = line[j]![1] * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let worst = -1, wd = tolM;
    for (let k = i + 1; k < j; k++) {
      const px = line[k]![0] * kx, py = line[k]![1] * ky;
      const u = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const d = Math.hypot(px - ax - u * dx, py - ay - u * dy);
      if (d > wd) { wd = d; worst = k; }
    }
    if (worst > 0) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
  }
  return line.filter((_, k) => keep[k]);
}

/** The closest spot on any of the lines to `p`, and how far it is; null when there are no lines. */
export function closestOn(lines: readonly (readonly LngLat[])[], p: LngLat): { at: LngLat; m: number; line: number; seg: number } | null {
  const kx = Math.cos(p[1] * RAD);
  let best: { at: LngLat; m: number; line: number; seg: number } | null = null;
  lines.forEach((l, li) => {
    for (let i = 0; i + 1 < l.length; i++) {
      const [ax, ay] = l[i]!, [bx, by] = l[i + 1]!;
      const dx = (bx - ax) * kx, dy = by - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((p[0] - ax) * kx * dx + (p[1] - ay) * dy) / len)) : 0;
      const q: LngLat = [ax + (bx - ax) * t, ay + (by - ay) * t];
      const m = metres(q, p);
      if (!best || m < best.m) best = { at: q, m, line: li, seg: i };
    }
  });
  return best;
}

/**
 * The way from one point to another along trails (drawing a route with
 * "follow trails"). Each end is put onto the closest trail within `snapM`
 * metres (inside a segment, not only at a bend), and the shortest way over
 * the trails joins them: of several ways, the shortest in distance. The way
 * starts and ends on the trail. Null when either end is too far from a trail,
 * or no trail joins them.
 */
export function wayAlong(lines: readonly (readonly LngLat[])[], from: LngLat, to: LngLat, snapM = 60): LngLat[] | null {
  const cut = lines.map((l) => [...l]);
  const ends: LngLat[] = [];
  for (const p of [from, to]) {
    const c = closestOn(cut, p);
    if (!c || c.m > snapM) return null;
    cut[c.line]!.splice(c.seg + 1, 0, c.at);
    ends.push(c.at);
  }
  const net = network(cut, 3, true);
  const nodeAt = (p: LngLat) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < net.pts.length; i++) { const d = metres(net.pts[i]!, p); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const a = nodeAt(ends[0]!), b = nodeAt(ends[1]!);
  if (a < 0 || b < 0) return null;
  if (a === b) return [ends[0]!, ends[1]!];
  const { dist, prev } = shortest(net, a);
  if (dist[b] === Infinity) return null;
  const way: LngLat[] = [];
  for (let i = b; i >= 0; i = prev[i]!) way.push(net.pts[i]!);
  way.reverse();
  return way;
}

/** The lines as one network for finding ways over it: close points merged, tile cuts, gaps and crossings joined. */
export function networkOf(lines: readonly (readonly LngLat[])[], snapM = 3): Net {
  return network(lines, snapM, true);
}

/** Shortest ways from the nearest of several points over a network; `prev` leads back to that point. */
export function shortestFrom(net: Net, from: readonly number[]): { dist: Float64Array; prev: Int32Array } {
  return shortest(net, from);
}

/**
 * A way back from a route's end to its start along other trails, to make a
 * loop (Kaden, Dec 13). Trails within `avoidM` of the way out cost `penalty`
 * times their length, so a different way is taken where one exists. `shared`
 * is the part of the way back that runs along the way out (0 to 1), and
 * `newM` the metres of it that do not: near none, there is no other way. Null
 * when no trail leads back.
 */
export function wayBack(lines: readonly (readonly LngLat[])[], out: readonly LngLat[], avoidM = 25, penalty = 6): { way: LngLat[]; shared: number; newM: number } | null {
  if (out.length < 2) return null;
  const from = out[out.length - 1]!, to = out[0]!;
  const cut = lines.map((l) => [...l]);
  const ends: LngLat[] = [];
  for (const p of [from, to]) {
    const c = closestOn(cut, p);
    if (!c || c.m > 60) return null;
    cut[c.line]!.splice(c.seg + 1, 0, c.at);
    ends.push(c.at);
  }
  const net = network(cut, 3, true);
  // The way out as points about every 10 m, in a grid, for "is this near the way out".
  const outPts: LngLat[] = [];
  for (let i = 0; i < out.length; i++) {
    const a = out[i]!, b = out[i + 1];
    outPts.push(a);
    if (!b) continue;
    const k = Math.floor(metres(a, b) / 10);
    for (let j = 1; j < k; j++) outPts.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  const CELL = 0.001;
  const cells = new Map<string, LngLat[]>();
  for (const p of outPts) {
    const key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
    const list = cells.get(key);
    if (list) list.push(p); else cells.set(key, [p]);
  }
  const nearOut = (p: LngLat) => {
    const cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const q of cells.get(`${cx + dx},${cy + dy}`) ?? []) if (metres(p, q) <= avoidM) return true;
    return false;
  };
  const along = net.pts.map(nearOut);
  for (let a = 0; a < net.adj.length; a++) {
    for (const [b, w] of net.adj[a]!) if (along[a] && along[b]) net.adj[a]!.set(b, w * penalty);
  }
  const nodeAt = (p: LngLat) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < net.pts.length; i++) { const d = metres(net.pts[i]!, p); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const a = nodeAt(ends[0]!), b = nodeAt(ends[1]!);
  const { dist, prev } = shortest(net, a);
  if (a < 0 || b < 0 || dist[b] === Infinity) return null;
  const way: LngLat[] = [];
  for (let i = b; i >= 0; i = prev[i]!) way.push(net.pts[i]!);
  way.reverse();
  let sharedM = 0, total = 0;
  for (let i = 1; i < way.length; i++) {
    const m = metres(way[i - 1]!, way[i]!);
    total += m;
    if (nearOut([(way[i - 1]![0] + way[i]![0]) / 2, (way[i - 1]![1] + way[i]![1]) / 2])) sharedM += m;
  }
  return { way, shared: total ? sharedM / total : 1, newM: total - sharedM };
}
