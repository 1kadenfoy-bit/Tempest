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

interface Net { pts: LngLat[]; adj: Map<number, number>[] }

/** The lines as a network, with points closer than `snapM` metres merged. */
function network(lines: readonly (readonly LngLat[])[], snapM: number): Net {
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
  for (const c of leaves) {
    const p = pts[c]!;
    const kx = 111_320 * Math.cos(p[1] * RAD), ky = 111_320;
    for (const [a, b] of segs) {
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
  for (let x = 0; x < leaves.length; x++) {
    for (let y = x + 1; y < leaves.length; y++) {
      if (metres(pts[leaves[x]!]!, pts[leaves[y]!]!) <= GAP_M) link(leaves[x]!, leaves[y]!);
    }
  }
  return { pts, adj };
}

/** A piece's end this close to another piece's line lies on it. */
const ON_SEGMENT_M = 10;
/** Ends of the same trail this close are joined across a gap. */
const GAP_M = 40;

/** Shortest distances from one point over the network (Dijkstra with a small binary heap). */
function shortest(net: Net, from: number): { dist: Float64Array; prev: Int32Array } {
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
  dist[from] = 0;
  push(0, from);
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

/**
 * The way from one point to another along trails (drawing a route with
 * "follow trails"): each end goes to the nearest trail point within `snapM`
 * metres, and the shortest way over the trails joins them. Null when either
 * end is too far from a trail, or no trail joins them.
 */
export function wayAlong(lines: readonly (readonly LngLat[])[], from: LngLat, to: LngLat, snapM = 60): LngLat[] | null {
  // Each end is first put onto the trail at its closest spot (inside a segment, not only at a
  // bend), so the way starts and ends beside the taps instead of running on to the next bend.
  const cut = lines.map((l) => [...l]);
  for (const p of [from, to]) {
    const kx = Math.cos((p[1] * Math.PI) / 180);
    let best: { l: number; i: number; q: LngLat } | null = null, bd = Infinity;
    cut.forEach((l, li) => {
      for (let i = 0; i + 1 < l.length; i++) {
        const [ax, ay] = l[i]!, [bx, by] = l[i + 1]!;
        const dx = (bx - ax) * kx, dy = by - ay, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, (((p[0] - ax) * kx) * dx + (p[1] - ay) * dy) / len)) : 0;
        const q: LngLat = [ax + (bx - ax) * t, ay + (by - ay) * t];
        const d = metres(q, p);
        if (d < bd) { bd = d; best = { l: li, i, q }; }
      }
    });
    if (best && bd <= snapM) { const b: { l: number; i: number; q: LngLat } = best; cut[b.l]!.splice(b.i + 1, 0, b.q); }
  }
  const net = network(cut, 3);
  const nearest = (p: LngLat) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < net.pts.length; i++) { const d = metres(net.pts[i]!, p); if (d < bd) { bd = d; best = i; } }
    return bd <= snapM ? best : -1;
  };
  const a = nearest(from), b = nearest(to);
  if (a < 0 || b < 0) return null;
  const { dist, prev } = shortest(net, a);
  if (dist[b] === Infinity) return null;
  const way: LngLat[] = [];
  for (let i = b; i >= 0; i = prev[i]!) way.push(net.pts[i]!);
  way.reverse();
  return [from, ...way, to];
}
