// Currents over a box of the map, put together from several forecasts: the
// finest one that has water at a square speaks for it, the next ones fill the
// rest. Pure numbers, metres a second towards the east and north.
import { sampleGrid } from './map';

type Box = readonly [number, number, number, number];
export interface Currents { bbox: [number, number, number, number]; nx: number; ny: number; east: Float32Array; north: Float32Array }

/** The parts laid over each other on one grid, the first with water at a square speaking for it. */
export function layOver(bbox: Box, nx: number, ny: number, parts: readonly Currents[]): Currents {
  const east = new Float32Array(nx * ny).fill(NaN), north = new Float32Array(nx * ny).fill(NaN), [w, s, e, n] = bbox;
  const grids = parts.map((p) => ({ u: { bbox: p.bbox, nx: p.nx, ny: p.ny, values: p.east }, v: { bbox: p.bbox, nx: p.nx, ny: p.ny, values: p.north }, box: p.bbox }));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const lon = w + ((i + 0.5) / nx) * (e - w), lat = s + ((j + 0.5) / ny) * (n - s), k = j * nx + i;
    for (const g of grids) {
      if (lon < g.box[0] || lon > g.box[2] || lat < g.box[1] || lat > g.box[3]) continue;
      const u = sampleGrid(g.u, lon, lat);
      if (!Number.isFinite(u)) continue;
      east[k] = u; north[k] = sampleGrid(g.v, lon, lat);
      break;
    }
  }
  return { bbox: [w, s, e, n], nx, ny, east, north };
}

const RAD = Math.PI / 180;
/** How far (radians, clockwise) the grid of a forecast on a turned globe leans from true north at a place. `pole`: where its north pole lies. */
export function gridLean(lat: number, lon: number, pole: { lat: number; lon: number }): number {
  const d = (pole.lon - lon) * RAD, p = pole.lat * RAD, y = lat * RAD;
  return Math.atan2(Math.sin(d) * Math.cos(p), Math.cos(y) * Math.sin(p) - Math.sin(y) * Math.cos(p) * Math.cos(d));
}
/** A current along such a grid's own sides, turned towards the true east and north. */
export function toEarth(along: number, up: number, lean: number): { east: number; north: number } {
  const c = Math.cos(lean), s = Math.sin(lean);
  return { east: along * c + up * s, north: up * c - along * s };
}
/** The same for a whole grid of them, in place. */
export function turnToEarth(f: Currents, pole: { lat: number; lon: number }): Currents {
  const [w, s, e, n] = f.bbox;
  for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
    const k = j * f.nx + i, t = toEarth(f.east[k]!, f.north[k]!, gridLean(s + ((j + 0.5) / f.ny) * (n - s), w + ((i + 0.5) / f.nx) * (e - w), pole));
    f.east[k] = t.east; f.north[k] = t.north;
  }
  return f;
}
