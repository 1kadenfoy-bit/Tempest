// Where a cornice can hang: the edges in the ground where it falls away
// steeply on one side and not on the other. Wind blowing over such an edge
// drops its snow just past it, and the snow builds out over the drop.
//
// The edges come from the ground's shape alone, so they are found once for a
// stretch of country; the wind then says which of them are loaded
// (core/snow/cornice-load.ts). Runs in a worker (app/snow/snow-worker.ts).

/** Ground heights (m), rows north to south, `step` metres apart. */
export interface HeightGrid { data: Float32Array; width: number; height: number; step: number }

/** One edge: points along it, about `STEP_M` apart. */
export interface Edge {
  /** Where (cells from the grid's corner, east and south) and how high (m). */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Towards the steep side: a unit vector, east and north. */
  east: Float32Array;
  north: Float32Array;
  /** How steeply the ground falls on that side (metres a metre). */
  drop: Float32Array;
}

/** The ground is compared this far to either side (m). */
const ACROSS_M = 36;
/** The steep side falls at least this steeply (31°): a gentler one drifts over without an overhang. */
const STEEP = 0.6;
/** Behind the edge the ground may rise this much (it is the top, not a step in a face), and fall this much. */
const RISE = 0.25, FALL = -0.9;
/** Once found, an edge carries on where the ground is a little less sharp than that (24°, and rising this much behind). */
const STILL_STEEP = 0.45, STILL_RISE = 0.35;
/** And no higher ground stands close behind it, for the wind to come over (this far back, rising this much on the way): a step in a face is no ridge. */
const OPEN_M = 110, OPEN_RISE = 0.25;
/** Points along an edge (m), and the shortest edge kept. */
const STEP_M = 12, SHORTEST_M = 120;
const DIRECTIONS = 16;
const MOST_STEPS = 400;
/** An edge carries on over this many points that miss the mark. */
const GAP = 3;
/** The share of the edge's direction taken anew at each point, so it bends with the ridge and does not jump. */
const TURN = 0.45;

/** The heights evened out with their neighbours, so a boulder or a survey's noise is no ridge. */
function smoothed(g: HeightGrid): Float32Array {
  const { width: w, height: h, data } = g, a = new Float32Array(data.length), b = new Float32Array(data.length);
  const rounds = Math.max(1, Math.round((8 / g.step) ** 2 * 2));
  let from = data;
  for (let r = 0; r < rounds; r++) {
    for (let y = 0; y < h; y++) for (let x = 0, k = y * w; x < w; x++, k++) a[k] = (from[x ? k - 1 : k]! + 2 * from[k]! + from[x < w - 1 ? k + 1 : k]!) / 4;
    for (let y = 0; y < h; y++) for (let x = 0, k = y * w; x < w; x++, k++) b[k] = (a[y ? k - w : k]! + 2 * a[k]! + a[y < h - 1 ? k + w : k]!) / 4;
    from = b;
  }
  return b;
}

/** Every edge of the ground at least `lowest` metres high, the sharpest first. */
export function ridgeEdges(g: HeightGrid, lowest: number): Edge[] {
  const s = smoothed(g), { width: w, height: h, step } = g;
  const reach = ACROSS_M / step, open = OPEN_M / step, rim = Math.ceil(open) + 2;
  const at = (x: number, y: number): number => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * w + i;
    return (s[k]! * (1 - u) + s[k + 1]! * u) * (1 - v) + (s[k + w]! * (1 - u) + s[k + w + 1]! * u) * v;
  };
  const inside = (x: number, y: number) => x >= rim && y >= rim && x < w - rim && y < h - rim;

  // Which cells stand on an edge, and facing which way.
  const ways = Array.from({ length: DIRECTIONS }, (_, d) => {
    const a = (d / DIRECTIONS) * 2 * Math.PI, dx = Math.sin(a), dy = -Math.cos(a), ox = Math.round(dx * reach), oy = Math.round(dy * reach);
    return { dx, dy, off: oy * w + ox, far: Math.hypot(ox, oy) * step, back: Math.round(dy * open) * w + Math.round(dx * open) };
  });
  const seeds: { k: number; d: number; sharp: number }[] = [];
  for (let y = rim; y < h - rim; y++) for (let x = rim; x < w - rim; x++) {
    const k = y * w + x, z = s[k]!;
    if (!(z >= lowest)) continue;
    let best = 0, way = -1;
    for (let d = 0; d < DIRECTIONS; d++) {
      const { off, far } = ways[d]!, drop = (z - s[k + off]!) / far;
      if (drop < STEEP) continue;
      const rise = (s[k - off]! - z) / far;
      if (rise > RISE || rise < FALL || (s[k - ways[d]!.back]! - z) / OPEN_M > OPEN_RISE) continue;
      if (drop - rise > best) { best = drop - rise; way = d; }
    }
    if (way >= 0) seeds.push({ k, d: way, sharp: best });
  }
  seeds.sort((a, b) => b.sharp - a.sharp);

  /** Which ways an edge already runs through each cell. */
  const taken = new Uint16Array(w * h);
  const wayOf = (nx: number, ny: number) => (Math.round((Math.atan2(nx, -ny) / (2 * Math.PI)) * DIRECTIONS) + DIRECTIONS) % DIRECTIONS;
  const near = (d: number) => { let m = 0; for (let q = -3; q <= 3; q++) m |= 1 << ((d + q + DIRECTIONS) % DIRECTIONS); return m; };
  const wide = Math.max(1, Math.round(24 / step));
  const take = (x: number, y: number, nx: number, ny: number) => {
    const m = near(wayOf(nx, ny)), i = Math.round(x), j = Math.round(y);
    for (let b = -wide; b <= wide; b++) for (let a = -wide; a <= wide; a++) taken[(j + b) * w + i + a]! |= m;
  };
  const isTaken = (x: number, y: number, nx: number, ny: number) => (taken[Math.round(y) * w + Math.round(x)]! & (1 << wayOf(nx, ny))) !== 0;

  interface Spot { x: number; y: number; nx: number; ny: number; ok: boolean }
  /** From one point of an edge to the next, `side` telling which way along it; null past the grid's rim. */
  const onward = (p: Spot, side: 1 | -1): Spot | null => {
    let x = p.x - p.ny * side * (STEP_M / step), y = p.y + p.nx * side * (STEP_M / step);
    if (!inside(x, y)) return null;
    // Downhill on the steep side.
    const ax = x + p.nx * reach * 0.7, ay = y + p.ny * reach * 0.7, gx = at(ax - 1, ay) - at(ax + 1, ay), gy = at(ax, ay - 1) - at(ax, ay + 1), gl = Math.hypot(gx, gy) || 1;
    let nx = p.nx * (1 - TURN) + (gx / gl) * TURN, ny = p.ny * (1 - TURN) + (gy / gl) * TURN;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    // Back onto the sharpest line, a little to either side.
    let best = -Infinity, bx = x, by = y;
    for (let o = -1.5; o <= 1.5; o += 0.5) {
      const m = (o * 10) / step, cx = x + nx * m, cy = y + ny * m;
      if (!inside(cx, cy)) continue;
      const v = 2 * at(cx, cy) - at(cx + nx * reach, cy + ny * reach) - at(cx - nx * reach, cy - ny * reach) - Math.abs(o) * 0.4;
      if (v > best) { best = v; bx = cx; by = cy; }
    }
    x = bx; y = by;
    if (!inside(x, y)) return null;
    const z = at(x, y), drop = (z - at(x + nx * reach, y + ny * reach)) / ACROSS_M, rise = (at(x - nx * reach, y - ny * reach) - z) / ACROSS_M;
    return { x, y, nx, ny, ok: z >= lowest && drop >= STILL_STEEP && rise <= STILL_RISE && rise >= FALL && (at(x - nx * open, y - ny * open) - z) / OPEN_M <= OPEN_RISE };
  };

  const edges: { edge: Edge; long: number }[] = [];
  for (const seed of seeds) {
    const { dx, dy } = ways[seed.d]!, first: Spot = { x: seed.k % w, y: Math.floor(seed.k / w), nx: dx, ny: dy, ok: true };
    if (isTaken(first.x, first.y, dx, dy)) continue;
    const arm = (side: 1 | -1): Spot[] => {
      const out: Spot[] = [];
      let p: Spot | null = first, missed = 0;
      while (out.length < MOST_STEPS && (p = onward(p, side))) {
        if (isTaken(p.x, p.y, p.nx, p.ny)) break;
        missed = p.ok ? 0 : missed + 1;
        if (missed > GAP) break;
        out.push(p);
      }
      while (out.length && !out.at(-1)!.ok) out.pop();
      return out;
    };
    const line = [...arm(-1).reverse(), first, ...arm(1)];
    for (const p of line) take(p.x, p.y, p.nx, p.ny);
    if ((line.length - 1) * STEP_M < SHORTEST_M) continue;
    edges.push({ edge: drawnThrough(line), long: line.length });
  }
  return edges.sort((a, b) => b.long - a.long).map((e) => e.edge);

  /** The points as an edge: evened out along it, facing square to it. */
  function drawnThrough(line: Spot[]): Edge {
    const n = line.length, even = (v: (p: Spot) => number, r: number) => Float32Array.from(line, (_, i) => {
      const m = Math.min(r, i, n - 1 - i);
      let sum = 0;
      for (let q = i - m; q <= i + m; q++) sum += v(line[q]!);
      return sum / (2 * m + 1);
    });
    const x = even((p) => p.x, 2), y = even((p) => p.y, 2), nx = even((p) => p.nx, 3), ny = even((p) => p.ny, 3);
    const z = new Float32Array(n), east = new Float32Array(n), north = new Float32Array(n), drop = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      let ex = -(y[b]! - y[a]!), ey = x[b]! - x[a]!;
      const l = Math.hypot(ex, ey) || 1;
      ex /= l; ey /= l;
      if (ex * nx[i]! + ey * ny[i]! < 0) { ex = -ex; ey = -ey; }
      east[i] = ex; north[i] = -ey;
      z[i] = at(x[i]!, y[i]!);
      drop[i] = (z[i]! - at(x[i]! + ex * reach, y[i]! + ey * reach)) / ACROSS_M;
    }
    return { x, y, z, east, north, drop };
  }
}
