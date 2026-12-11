// Which source fills each spot on screen (Kaden, Dec 5: "model borders").
//
// Auto: every spot shows the best source that reaches it at the cursor's time:
// the spot's own chain (the picker at that point, core/sources/catalogue.ts),
// its first model with a run that serves the time, else any other source that
// covers it, so no gap is left that some source could fill. A source picked
// by hand: only that source, and nothing where it does not reach.
//
// From that choice, per spot, this file works out:
// - a mask of the screen: which source each small square shows, so the GPU
//   draws every pixel from one source only (a hard edge, never a blend);
// - which profile nodes each source must be asked for, and where (a node
//   outside a model's area is asked at the nearest spot inside it: the point
//   service refuses a whole request when one place is outside the model);
// - the box each source's grid must cover;
// - the border lines, traced from the coverage outlines, with the source on
//   each side.
// Pure logic: no map library, no provider.
import { pickModels, type Catalogue, type SourceEntry } from './catalogue';
import type { Area, Box, Ring } from './area';

/** The source shown at a spot, or null where no source of the layer reaches (or the one picked by hand does not). */
export type Chooser = (lon: number, lat: number) => string | null;

/** A mask value: no source here (the grey map shows). */
export const NONE = 255;

// ---------------------------------------------------------------------------
// Containment, quick: each ring's box is checked first, then only the edges
// that reach the point's latitude.
//
// Task 18 (Dec 11): on Kaden's phone "Auto by area: plan the screen" led
// most of the remaining stops while moving the map in BC (0.06 to 0.12 s
// each). Each pick tested the spot against every edge of each model's
// outline, thousands of them. An edge can only count for a spot when the
// spot's latitude lies between its ends, so each outline's edges are filed
// once into bands of latitude, and a spot reads only its band's. The answer
// is the same: the edges left out are exactly ones that never count
// (plan-index.test.ts compares with the old test on every model's outline).

/** Bands of latitude per ring. */
const BANDS = 256;
interface RingIndex { box: Box; s: number; dy: number; bands: Int32Array[] }
const ringIndexes = new WeakMap<Ring, RingIndex>();

function indexOf(r: Ring): RingIndex {
  let idx = ringIndexes.get(r);
  if (idx) return idx;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of r) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const dy = n > s ? (n - s) / BANDS : 1;
  const band = (y: number) => Math.min(BANDS - 1, Math.max(0, Math.floor((y - s) / dy)));
  const lists: number[][] = Array.from({ length: BANDS }, () => []);
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const yi = r[i]![1], yj = r[j]![1];
    // Every band the edge's latitudes reach (ends included): the only bands where it can count.
    for (let b = band(Math.min(yi, yj)); b <= band(Math.max(yi, yj)); b++) lists[b]!.push(i);
  }
  idx = { box: [w, s, e, n], s, dy, bands: lists.map((l) => Int32Array.from(l)) };
  ringIndexes.set(r, idx);
  return idx;
}

function inRing(ring: Ring, x: number, y: number): boolean {
  const { box: [w, s, e, n], dy, bands } = indexOf(ring);
  // (A spot that is not a number is never inside, as before.)
  if (!(x >= w && x <= e && y >= s && y <= n)) return false;
  const edges = bands[Math.min(BANDS - 1, Math.max(0, Math.floor((y - s) / dy)))]!;
  let inside = false;
  for (let k = 0; k < edges.length; k++) {
    const i = edges[k]!;
    const j = i === 0 ? ring.length - 1 : i - 1;
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether an area holds a point (as core/sources/area.ts, faster for many points). Longitudes may be a turn off. */
export function holds(area: Area, lon: number, lat: number): boolean {
  if (area.world) return true;
  for (const r of area.rings) if (inRing(r, lon, lat) || inRing(r, lon + 360, lat) || inRing(r, lon - 360, lat)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Choosers.

/**
 * Auto's choice at each spot. `ok`: the source can be shown for this layer at
 * the cursor's time (it carries what the layer needs and its run serves the
 * time). At a spot: its chain, in hand-over order, then any other source in a
 * chain that holds the spot, sharpest first; the first that is `ok`. Worked
 * out once per set of areas holding the spot, so a mask costs a few picks.
 */
export function autoChooser(cat: Catalogue, ok: (id: string) => boolean, kind: 'model' | 'air-model' = 'model'): Chooser {
  const own = cat.sources.filter((s) => s.kind === kind);
  const inChains = new Set(cat.chains.flatMap((c) => c.models));
  const regional = own.filter((s) => !s.area.world && inChains.has(s.id));
  const spare = own.filter((s) => inChains.has(s.id)).sort((a, b) => (a.gridKm ?? Infinity) - (b.gridKm ?? Infinity));
  const memo = new Map<string, string | null>();
  return (lon, lat) => {
    let key = '';
    for (const s of regional) key += holds(s.area, lon, lat) ? '1' : '0';
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const order: SourceEntry[] = pickModels(cat, { kind, where: { lon, lat } });
    const rest = spare.filter((s) => !order.includes(s) && holds(s.area, lon, lat));
    const id = [...order, ...rest].find((s) => ok(s.id))?.id ?? null;
    memo.set(key, id);
    return id;
  };
}

/** A source picked by hand: itself where its area reaches, nothing elsewhere (no stand-in, no fill-in). */
export function handChooser(id: string, area: Area, ok = true): Chooser {
  return (lon, lat) => (ok && holds(area, lon, lat) ? id : null);
}

// ---------------------------------------------------------------------------
// The mask.

const toLon = (x: number) => x * 360 - 180;
const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
export const mercX = (lon: number) => (lon + 180) / 360;
export const mercY = (lat: number) => (1 - Math.asinh(Math.tan((Math.max(-85.06, Math.min(85.06, lat)) * Math.PI) / 180)) / Math.PI) / 2;

/**
 * Which source each square of a box shows. `merc`: Web Mercator 0..1, west x,
 * north y, east x, south y (x may run past 0 or 1 beyond the 180° line). Rows
 * north to south. `data`: an index into `ids`, or NONE.
 */
export interface SourceMask {
  merc: [number, number, number, number];
  width: number;
  height: number;
  data: Uint8Array;
  ids: string[];
}

/**
 * The mask for a box. Spots are tested every few squares; a block whose
 * corners agree is filled at once, and only blocks along a border are tested
 * square by square, so a full-screen mask costs a few thousand tests.
 */
export function sourceMask(merc: [number, number, number, number], width: number, height: number, choose: Chooser, block = 8): SourceMask {
  const [x0, y0, x1, y1] = merc;
  const ids: string[] = [];
  const index = (id: string | null) => {
    if (id === null) return NONE;
    let k = ids.indexOf(id);
    if (k < 0) { k = ids.length; ids.push(id); }
    return k;
  };
  const at = (i: number, j: number) => index(choose(toLon(x0 + ((i + 0.5) / width) * (x1 - x0)), toLat(y0 + ((j + 0.5) / height) * (y1 - y0))));
  const data = new Uint8Array(width * height);
  const cols = Math.ceil(width / block) + 1, rows = Math.ceil(height / block) + 1;
  const corner = new Uint8Array(cols * rows);
  for (let b = 0; b < rows; b++) for (let a = 0; a < cols; a++) corner[b * cols + a] = at(Math.min(width - 1, a * block), Math.min(height - 1, b * block));
  for (let b = 0; b < rows - 1; b++) {
    for (let a = 0; a < cols - 1; a++) {
      const c = corner[b * cols + a]!;
      const same = corner[b * cols + a + 1] === c && corner[(b + 1) * cols + a] === c && corner[(b + 1) * cols + a + 1] === c;
      for (let j = b * block; j < Math.min(height, (b + 1) * block); j++) {
        for (let i = a * block; i < Math.min(width, (a + 1) * block); i++) data[j * width + i] = same ? c : at(i, j);
      }
    }
  }
  return { merc, width, height, data, ids };
}

/** The one source the whole mask shows (no border needed), or null when it shows several or none. */
export function onlySource(m: SourceMask): string | null {
  const first = m.data[0]!;
  if (first === NONE) return null;
  for (let k = 1; k < m.data.length; k++) if (m.data[k] !== first) return null;
  return m.ids[first]!;
}

/** Whether any square of the mask shows nothing (a source picked by hand that does not reach all of it). */
export const hasGap = (m: SourceMask): boolean => m.data.includes(NONE);

/** Each source's box in longitude and latitude (squares' edges, not centres); longitudes as the mask's. */
export function regionBoxes(m: SourceMask): Map<string, Box> {
  const [x0, y0, x1, y1] = m.merc;
  const out = new Map<string, Box>();
  for (let j = 0; j < m.height; j++) {
    for (let i = 0; i < m.width; i++) {
      const k = m.data[j * m.width + i]!;
      if (k === NONE) continue;
      const id = m.ids[k]!;
      const w = toLon(x0 + (i / m.width) * (x1 - x0)), e = toLon(x0 + ((i + 1) / m.width) * (x1 - x0));
      const n = toLat(y0 + (j / m.height) * (y1 - y0)), s = toLat(y0 + ((j + 1) / m.height) * (y1 - y0));
      const b = out.get(id);
      if (!b) out.set(id, [w, s, e, n]);
      else { if (w < b[0]) b[0] = w; if (s < b[1]) b[1] = s; if (e > b[2]) b[2] = e; if (n > b[3]) b[3] = n; }
    }
  }
  return out;
}

/** The source at a spot of the mask (lon may be a turn off), or null outside the mask or where nothing is shown. */
export function maskAt(m: SourceMask, lon: number, lat: number): string | null {
  const [x0, y0, x1, y1] = m.merc;
  const y = Math.floor(((mercY(lat) - y0) / (y1 - y0)) * m.height);
  if (y < 0 || y >= m.height) return null;
  for (const turn of [0, -1, 1]) {
    const x = Math.floor(((mercX(lon) + turn - x0) / (x1 - x0)) * m.width);
    if (x >= 0 && x < m.width) { const k = m.data[y * m.width + x]!; return k === NONE ? null : m.ids[k]!; }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Profile nodes per source.

export interface NodeAsk {
  /** The node's index in the lattice (row-major: latitude, then longitude). */
  node: number;
  /** Where to ask: the node itself, or the nearest spot inside the source's area. */
  lat: number;
  lon: number;
}

/**
 * For each source on the mask, the lattice nodes its pixels blend between
 * (the corners of every lattice cell it shows in), and where each is asked:
 * at the node when the source's area holds it, else at the nearest square
 * the source shows (snapped to a tenth of the lattice spacing, so small pans
 * ask the same places). Nodes outside the lattice's cells are left out.
 */
export function nodePlan(lattice: { lons: readonly number[]; lats: readonly number[] }, m: SourceMask, areaOf: (id: string) => Area): Map<string, NodeAsk[]> {
  const { lons, lats } = lattice;
  const nx = lons.length;
  const [x0, y0, x1, y1] = m.merc;
  const cellOf = (axis: readonly number[], v: number) => {
    if (v < axis[0]! || v > axis[axis.length - 1]!) return -1;
    let i = 0;
    while (i < axis.length - 2 && axis[i + 1]! < v) i++;
    return i;
  };
  // Which sources show in each lattice cell, and every square each shows (to find the nearest).
  const cells = new Map<string, Set<number>>();
  const squares = new Map<string, [number, number][]>();
  const stride = Math.max(1, Math.floor(Math.min(m.width, m.height) / 96));
  for (let j = 0; j < m.height; j += 1) {
    const lat = toLat(y0 + ((j + 0.5) / m.height) * (y1 - y0));
    const cy = cellOf(lats, lat);
    for (let i = 0; i < m.width; i += 1) {
      const k = m.data[j * m.width + i]!;
      if (k === NONE) continue;
      const id = m.ids[k]!;
      const lon = toLon(x0 + ((i + 0.5) / m.width) * (x1 - x0));
      if (i % stride === 0 && j % stride === 0) { let sq = squares.get(id); if (!sq) squares.set(id, (sq = [])); sq.push([lon, lat]); }
      const cx = cy < 0 ? -1 : cellOf(lons, lon);
      if (cx < 0) continue;
      let set = cells.get(id);
      if (!set) cells.set(id, (set = new Set()));
      set.add(cy * (nx - 1) + cx);
    }
  }
  const snap = Math.max(1e-4, ((lons[1] ?? lons[0]! + 1) - lons[0]!) / 10);
  const out = new Map<string, NodeAsk[]>();
  for (const [id, set] of cells) {
    const area = areaOf(id);
    const nodes = new Set<number>();
    for (const c of set) {
      const cy = Math.floor(c / (nx - 1)), cx = c % (nx - 1);
      for (const n of [cy * nx + cx, cy * nx + cx + 1, (cy + 1) * nx + cx, (cy + 1) * nx + cx + 1]) nodes.add(n);
    }
    const asks: NodeAsk[] = [];
    for (const n of [...nodes].sort((a, b) => a - b)) {
      const lat = lats[Math.floor(n / nx)]!, lon = lons[n % nx]!;
      if (holds(area, lon, lat)) { asks.push({ node: n, lat, lon }); continue; }
      let best: [number, number] | null = null, bd = Infinity;
      for (const sq of squares.get(id) ?? []) {
        const d = (sq[0] - lon) ** 2 + (sq[1] - lat) ** 2;
        if (d < bd) { bd = d; best = sq; }
      }
      if (!best) continue;
      const sl = Math.round(best[1] / snap) * snap, so = Math.round(best[0] / snap) * snap;
      const [alat, alon] = holds(area, so, sl) ? [sl, so] : [best[1], best[0]];
      asks.push({ node: n, lat: Math.round(alat * 1e4) / 1e4, lon: Math.round(alon * 1e4) / 1e4 });
    }
    out.set(id, asks);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Border lines.

/** A stretch of border: its corners, and the source on each side when walking from the first corner (null: nothing shown there). */
export interface BorderPiece {
  coords: [number, number][];
  left: string | null;
  right: string | null;
}

/**
 * The borders on a box, traced along the coverage outlines (`rings`: every
 * outline where the choice can change, so a border between two sources whose
 * own outlines are not involved is found too). Each outline is walked in
 * short steps (`step` degrees); where the choice just left of a step differs
 * from just right of it, that step is border. Outlines that repeat (two
 * models on one grid) are walked once. Longitudes follow the box's (past the
 * 180° line, a turn east or west).
 */
export function borderLines(rings: readonly Ring[], choose: Chooser, box: Box, step: number): BorderPiece[] {
  const [bw, bs, be, bn] = box;
  const seen = new Set<string>();
  const pieces: BorderPiece[] = [];
  const eps = step / 4;
  for (const ring of rings) {
    if (ring.length < 2) continue;
    const key = `${ring.length}|${ring[0]!.join()}|${ring[Math.floor(ring.length / 2)]!.join()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const turn of [0, -360, 360]) {
      let cur: BorderPiece | null = null;
      const close = () => { if (cur && cur.coords.length > 1) pieces.push(cur); cur = null; };
      for (let k = 0; k < ring.length - 1; k++) {
        const ax = ring[k]![0] + turn, ay = ring[k]![1], bx = ring[k + 1]![0] + turn, by = ring[k + 1]![1];
        if (Math.max(ax, bx) < bw - step || Math.min(ax, bx) > be + step || Math.max(ay, by) < bs - step || Math.min(ay, by) > bn + step) { close(); continue; }
        const len = Math.hypot(bx - ax, by - ay);
        if (!len) continue;
        const n = Math.max(1, Math.ceil(len / step));
        const nxv = -(by - ay) / len, nyv = (bx - ax) / len;
        for (let q = 0; q < n; q++) {
          const px = ax + ((bx - ax) * q) / n, py = ay + ((by - ay) * q) / n;
          const qx = ax + ((bx - ax) * (q + 1)) / n, qy = ay + ((by - ay) * (q + 1)) / n;
          const mx = (px + qx) / 2, my = (py + qy) / 2;
          if (mx < bw || mx > be || my < bs || my > bn) { close(); continue; }
          const left = choose(mx + nxv * eps, my + nyv * eps), right = choose(mx - nxv * eps, my - nyv * eps);
          if (left === right) { close(); continue; }
          const c = cur as BorderPiece | null;
          if (c && c.left === left && c.right === right) c.coords.push([qx, qy]);
          else { close(); cur = { coords: [[px, py], [qx, qy]], left, right }; }
        }
      }
      close();
    }
  }
  return pieces;
}

// ---------------------------------------------------------------------------
// Steps.

/**
 * The step a source shows for the cursor's time: its nearest real step
 * (GDPS's profiles come every 3 hours), or null when the time is outside its
 * steps (before its first, after its last). `times`: the run's valid times;
 * its first (the analysis) is a step only for `withFirst`.
 */
export function nearestStep(times: readonly Date[], t: Date, withFirst = false): Date | null {
  const list = withFirst ? times : times.slice(1);
  if (!list.length) return null;
  const x = t.getTime();
  if (x < list[0]!.getTime() || x > list[list.length - 1]!.getTime()) return null;
  let best = list[0]!;
  for (const s of list) if (Math.abs(s.getTime() - x) < Math.abs(best.getTime() - x)) best = s;
  return best;
}

/** Hours between a run's steps around a time (3 for GDPS's profiles); 1 when it cannot tell. */
export function stepHoursAt(times: readonly Date[], t: Date): number {
  const x = t.getTime();
  for (let i = 1; i < times.length; i++) {
    if (times[i]!.getTime() >= x) return Math.max(1, Math.round((times[i]!.getTime() - times[i - 1]!.getTime()) / 3_600_000));
  }
  return 1;
}
