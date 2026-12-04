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

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether the area holds a point. Rings may run past ±180°, so the point is also tried a turn east and west. */
export function areaContains(area: Area, lon: number, lat: number): boolean {
  if (area.world) return true;
  return area.rings.some((r) => inRing(r, lon, lat) || inRing(r, lon + 360, lat) || inRing(r, lon - 360, lat));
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
