// Where a source has data: its area outline, and the tests the picker needs
// (does it hold a point, how much of a box does it hold). Pure geometry on
// plain longitude and latitude, no map library.

/** A closed ring of [longitude, latitude] corners. */
export type Ring = [number, number][];

/** A box on the map: west, south, east, north (west > east crosses the 180° line). */
export type Box = [west: number, south: number, east: number, north: number];

export interface Area {
  /** A plain name for people: "Canada", "British Columbia", "The world". */
  name: string;
  /** True for the whole Earth: holds every point. */
  world?: boolean;
  /** The outline: one ring per piece (no holes). Longitudes may run past ±180 (see `outlineFromRing`). */
  rings: Ring[];
}

export const WORLD: Area = { name: 'The world', world: true, rings: [] };

/**
 * An area from one outline ring, as a model's grid gives it. A ring that goes
 * once round a pole (its last corner 360° east or west of its first) is closed
 * over that pole, so a point near the pole tests inside.
 */
export function outlineFromRing(name: string, ring: Ring): Area {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last) return { name, rings: [] };
  if (Math.abs(Math.abs(last[0] - first[0]) - 360) < 1) {
    const meanLat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const pole = meanLat >= 0 ? 90 : -90;
    return { name, rings: [[...ring, [last[0], pole], [first[0], pole], first]] };
  }
  return { name, rings: [ring] };
}

/** A whole-Earth model's outline is its grid's box: call it the world. */
export function isWorldBox(ring: Ring): boolean {
  if (ring.length < 4) return false;
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return Math.max(...lons) - Math.min(...lons) >= 359 && Math.min(...lats) <= -89 && Math.max(...lats) >= 89;
}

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
// (adapters/openmeteo-maps/plan-index.test.ts compares with the old test on
// every model's outline).
//
// Task 15 (Dec 11): it was in core/sources/plan.ts, for the screen's plan
// only; the other area tests (how much of the view a model covers, for the
// picker, the runs to fetch, air quality) still read every edge, and on the
// globe they ran inside the map's frames. Now every area test uses it.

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

/** Whether the area holds a point. Rings may run past ±180°, so the point is also tried a turn east and west. */
export function areaContains(area: Area, lon: number, lat: number): boolean {
  if (area.world) return true;
  for (const r of area.rings) if (inRing(r, lon, lat) || inRing(r, lon + 360, lat) || inRing(r, lon - 360, lat)) return true;
  return false;
}

/** Points spread over a box: the centres of n by n equal cells, so each stands for an equal share. */
export function boxPoints(box: Box, n = 12): [number, number][] {
  const [w, s, e, north] = box;
  const width = e >= w ? e - w : e + 360 - w;
  const out: [number, number][] = [];
  for (let j = 0; j < n; j++) {
    const lat = s + ((north - s) * (j + 0.5)) / n;
    for (let i = 0; i < n; i++) {
      let lon = w + (width * (i + 0.5)) / n;
      if (lon > 180) lon -= 360;
      out.push([lon, lat]);
    }
  }
  return out;
}

/** The share of a box the area holds, 0 to 1, measured on a grid of points. */
export function coverage(area: Area, box: Box): number {
  if (area.world) return 1;
  const pts = boxPoints(box);
  return pts.filter(([x, y]) => areaContains(area, x, y)).length / pts.length;
}

function inBox(box: Box, lon: number, lat: number): boolean {
  const [w, s, e, n] = box;
  if (lat < s || lat > n) return false;
  const x = ((lon + 540) % 360) - 180;
  return e >= w ? x >= w && x <= e : x >= w || x <= e;
}

/** Whether an area and a box share any ground: some of the box is inside, or a corner of the outline is in the box. */
export function touches(area: Area, box: Box): boolean {
  return coverage(area, box) > 0 || area.rings.some((r) => r.some(([x, y]) => inBox(box, x, y)));
}

/** Two areas as one (Canada and the US). */
export function union(name: string, ...areas: Area[]): Area {
  if (areas.some((a) => a.world)) return { ...WORLD, name };
  return { name, rings: areas.flatMap((a) => a.rings) };
}

/**
 * The box a map screen shows, from its edges (west, east, south, north). The west
 * runs past the east when the view crosses the 180° line, and the whole width
 * when the view goes round the Earth (the globe zoomed out). Globe task 10: a
 * layer asks its sources only when their area touches this box.
 */
export function boxOfBounds(b: { getWest(): number; getEast(): number; getSouth(): number; getNorth(): number }): Box {
  const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  const s = Math.max(-90, b.getSouth()), n = Math.min(90, b.getNorth());
  if (b.getEast() - b.getWest() >= 359) return [-180, s, 180, n];
  return [wrap(b.getWest()), s, wrap(b.getEast()), n];
}
