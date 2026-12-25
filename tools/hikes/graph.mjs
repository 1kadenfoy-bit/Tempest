// The walking network: the trails, and the roads beside them, as stretches
// between the points that matter (junctions, starts, places), and shortest
// ways through it.
const RAD = Math.PI / 180;

/** Metres between two points in degrees × 10⁷: flat over such short distances. */
export function gap(lat1, lon1, lat2, lon2) {
  const x = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2e7) * RAD), y = lat2 - lat1;
  return Math.sqrt(x * x + y * y) * 0.0111195;
}

/** A queue that gives the smallest cost first. */
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(k, v) {
    let i = this.k.length;
    this.k.push(k); this.v.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= k) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p;
    }
    this.k[i] = k; this.v[i] = v;
  }
  pop() {
    const k0 = this.k[0], v0 = this.v[0], k = this.k.pop(), v = this.v.pop(), n = this.k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && this.k[c + 1] < this.k[c]) c++;
        if (this.k[c] >= k) break;
        this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
      }
      this.k[i] = k; this.v[i] = v;
    }
    return [k0, v0];
  }
}

/**
 * `ways`: [{ nodes, cost, ... }]; `marks`: nodes that must be points of the
 * network. Edges are numbered; edge e runs along ways[way[e]] from its node
 * index i0[e] to i1[e], between points a[e] and b[e].
 */
export function buildGraph(lat, lon, ways, marks) {
  const use = new Uint8Array(lat.length);
  for (const w of ways) {
    const n = w.nodes;
    for (let i = 0; i < n.length; i++) use[n[i]] = Math.min(2, use[n[i]] + (i === 0 || i === n.length - 1 ? 2 : 1));
  }
  for (const m of marks) if (use[m]) use[m] = 2;
  const point = new Int32Array(lat.length).fill(-1), node = [];
  const at = (n) => { if (point[n] < 0) { point[n] = node.length; node.push(n); } return point[n]; };
  const a = [], b = [], way = [], i0 = [], i1 = [], len = [], cost = [];
  ways.forEach((w, k) => {
    const n = w.nodes;
    let from = 0, m = 0;
    for (let i = 1; i < n.length; i++) {
      m += gap(lat[n[i - 1]], lon[n[i - 1]], lat[n[i]], lon[n[i]]);
      if (use[n[i]] < 2) continue;
      a.push(at(n[from])); b.push(at(n[i])); way.push(k); i0.push(from); i1.push(i); len.push(m); cost.push(m * w.cost);
      from = i; m = 0;
    }
  });
  const deg = new Int32Array(node.length + 1);
  for (let e = 0; e < a.length; e++) { deg[a[e]]++; deg[b[e]]++; }
  const first = new Int32Array(node.length + 1);
  for (let i = 0; i < node.length; i++) first[i + 1] = first[i] + deg[i];
  const fill = first.slice(), edges = new Int32Array(2 * a.length);
  for (let e = 0; e < a.length; e++) { edges[fill[a[e]]++] = e; edges[fill[b[e]]++] = e; }
  const g = { lat, lon, ways, node: Int32Array.from(node), point, a, b, way, i0, i1, len, cost, first, edges };
  g.dist = new Float64Array(node.length).fill(Infinity);
  g.prev = new Int32Array(node.length).fill(-1);
  g.touched = [];
  return g;
}

export const other = (g, e, p) => (g.a[e] === p ? g.b[e] : g.a[e]);

/**
 * Shortest ways from any of `from` ([point, cost to begin with]), by cost.
 * `visit(point, cost)` is called in order of cost; returning true stops.
 * `use(edge)` may leave edges out. Results stay in g.dist and g.prev until the next call.
 */
export function search(g, from, visit, use) {
  for (const p of g.touched) { g.dist[p] = Infinity; g.prev[p] = -1; }
  g.touched = [];
  const heap = new Heap();
  for (const [p, c] of from) if (c < g.dist[p]) { if (g.dist[p] === Infinity) g.touched.push(p); g.dist[p] = c; heap.push(c, p); }
  while (heap.size) {
    const [c, p] = heap.pop();
    if (c > g.dist[p]) continue;
    if (visit(p, c)) return p;
    for (let k = g.first[p]; k < g.first[p + 1]; k++) {
      const e = g.edges[k];
      if (use && !use(e)) continue;
      const q = other(g, e, p), d = c + g.cost[e];
      if (d < g.dist[q]) { if (g.dist[q] === Infinity) g.touched.push(q); g.dist[q] = d; g.prev[q] = e; heap.push(d, q); }
    }
  }
  return -1;
}

/** The edges from `p` back to where the last search began, in walking order from p. */
export function wayFrom(g, p) {
  const out = [];
  for (let q = p; g.prev[q] >= 0;) { const e = g.prev[q]; out.push(e); q = other(g, e, q); }
  return out;
}

export const lengthOf = (g, es) => es.reduce((m, e) => m + g.len[e], 0);

/** The line along edges walked in order from point `p`, as [lng, lat] degrees. */
export function lineOf(g, p, es) {
  const out = [], put = (n) => out.push([g.lon[n] / 1e7, g.lat[n] / 1e7]);
  put(g.node[p]);
  for (const e of es) {
    const n = g.ways[g.way[e]].nodes;
    if (g.a[e] === p) { for (let i = g.i0[e] + 1; i <= g.i1[e]; i++) put(n[i]); p = g.b[e]; }
    else { for (let i = g.i1[e] - 1; i >= g.i0[e]; i--) put(n[i]); p = g.a[e]; }
  }
  return out;
}
export const endOf = (g, p, es) => es.reduce((q, e) => other(g, e, q), p);
