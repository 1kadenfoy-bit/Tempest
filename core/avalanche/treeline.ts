// Where the trees stop, inside Avalanche Canada's forecast areas (Kaden, Dec 21
// 2026): the avalanche bands from the ground's real forest instead of one
// typical treeline per part of BC. Avalanche Canada defines the bands by trees:
// below treeline is the forest, treeline is where it thins out into open
// ground, alpine is open ground with few or no trees. public/avalanche/treeline.json
// (made by tools/build-treeline.mjs from ESA WorldCover's tree cover and the
// map's own ground heights) holds, for every cell of about 5 by 4.5 km and each
// way a slope faces, the top of the forest and the trees' limit. The bands stay
// put through the winter, as Avalanche Canada's do.
import type { BandHeights } from './slopes';

export interface TreelineFile {
  cell: [number, number];
  block: [number, number];
  /** Metres per unit of the stored heights. */
  step: number;
  built: string;
  /** "row,column" of each 1° block → base64 of its cells, 10 bytes each (see the file's layout). */
  blocks: Record<string, string>;
}

export interface TreelineGrid {
  dLat: number;
  dLon: number;
  step: number;
  rows: number;
  cols: number;
  built: string;
  blocks: Map<string, Uint8Array>;
}

const UNKNOWN = 255;
const VALUES = 10;

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseTreeline(doc: TreelineFile): TreelineGrid {
  const blocks = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(doc.blocks)) blocks.set(k, fromBase64(v));
  return { dLat: doc.cell[0], dLon: doc.cell[1], step: doc.step, rows: doc.block[0], cols: doc.block[1], built: doc.built, blocks };
}

/** A cell's ten values (in the file's steps), or null outside the forecast areas. Rows count south from 90° N, columns east from 180° W. */
function cellValues(g: TreelineGrid, r: number, c: number): Uint8Array | null {
  const br = Math.floor(r / g.rows), bc = Math.floor(c / g.cols);
  const b = g.blocks.get(`${br},${bc}`);
  if (!b) return null;
  const o = ((r - br * g.rows) * g.cols + (c - bc * g.cols)) * VALUES;
  const v = b.subarray(o, o + VALUES);
  return v.includes(UNKNOWN) ? null : v;
}

/**
 * How much each of north, east, south and west counts for a slope facing this
 * way (degrees from north, downhill), or null for flat ground (all aspects).
 */
export function aspectWeights(facing: number | null): [number, number, number, number] | null {
  if (facing === null || !Number.isFinite(facing)) return null;
  const w = [0, 90, 180, 270].map((a) => Math.max(0, Math.cos(((facing - a) * Math.PI) / 180))) as [number, number, number, number];
  const s = w[0] + w[1] + w[2] + w[3];
  return [w[0] / s, w[1] / s, w[2] / s, w[3] / s];
}

/** One cell's forest top and tree limit (m) for a slope facing with these weights. */
function cellHeights(v: Uint8Array, w: [number, number, number, number] | null, step: number): [number, number] {
  if (!w) return [v[8]! * step, v[9]! * step];
  let f = 0, t = 0;
  for (let a = 0; a < 4; a++) { f += w[a]! * v[a * 2]!; t += w[a]! * v[a * 2 + 1]!; }
  return [f * step, t * step];
}

/**
 * The band heights at a place, for a slope facing this way (null: any way),
 * blended smoothly between the four nearest cells; null outside the forecast
 * areas. `treeline` is the top of the forest, `alpine` the trees' limit.
 */
export function treelineAt(g: TreelineGrid, lat: number, lon: number, facing: number | null = null): BandHeights | null {
  return treelineWith(g, lat, lon, aspectWeights(facing));
}

export function treelineWith(g: TreelineGrid, lat: number, lon: number, w: [number, number, number, number] | null): BandHeights | null {
  // Position in cells, measured between cell centres.
  const y = (90 - lat) / g.dLat - 0.5, x = (lon + 180) / g.dLon - 0.5;
  const r0 = Math.floor(y), c0 = Math.floor(x);
  const fy = y - r0, fx = x - c0;
  let sw = 0, sf = 0, st = 0;
  for (const [dr, dc, k] of [[0, 0, (1 - fy) * (1 - fx)], [0, 1, (1 - fy) * fx], [1, 0, fy * (1 - fx)], [1, 1, fy * fx]] as const) {
    if (k <= 0) continue;
    const v = cellValues(g, r0 + dr, c0 + dc);
    if (!v) continue;
    const [f, t] = cellHeights(v, w, g.step);
    sw += k; sf += k * f; st += k * t;
  }
  if (sw < 0.25) return null; // mostly outside the areas
  return { treeline: sf / sw, alpine: Math.max(sf, st) / sw };
}

// The grid, once the app has loaded it (null until then, and where it is missing).
let grid: TreelineGrid | null = null;
export function setTreeline(g: TreelineGrid | null): void { grid = g; }
export function treeline(): TreelineGrid | null { return grid; }

// The way the ground at the pin faces (degrees from north, downhill), or null (flat, or not known yet).
let pinFacing: { lon: number; lat: number; facing: number | null } | null = null;
export function setPinFacing(lon: number, lat: number, facing: number | null): void { pinFacing = { lon, lat, facing }; }
/** The pin's facing, if it was worked out for this place. */
export function pinFacingAt(lon: number, lat: number): number | null {
  return pinFacing && Math.abs(pinFacing.lon - lon) < 1e-6 && Math.abs(pinFacing.lat - lat) < 1e-6 ? pinFacing.facing : null;
}

/**
 * Which way ground faces (degrees from north, downhill) from heights a step
 * east, west, north and south of it, or null where it is flatter than 5°.
 */
export function facingOf(east: number, west: number, north: number, south: number, stepM: number): number | null {
  const ge = (east - west) / (2 * stepM), gn = (north - south) / (2 * stepM);
  if (Math.hypot(ge, gn) < 0.0875) return null;
  return ((Math.atan2(-ge, -gn) * 180) / Math.PI + 360) % 360;
}
