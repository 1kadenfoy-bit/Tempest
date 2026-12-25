// The clouds over a piece of map, as numbers for the graphics chip: a box of
// cells, each with the share of sky covered at evenly spaced heights. Made from
// the forecast's humidity on pressure levels (clouds.ts). Pure sums, no UI.
import { coverAt, overGround, type AirLevel } from './clouds';

/** The air over a grid (rows south to north, columns west to east), level by level from the ground up. */
export interface AirBox {
  bbox: [west: number, south: number, east: number, north: number];
  nx: number;
  ny: number;
  /** Per level: height (m), temperature (°C) and humidity (%) for each cell; NaN where the model does not reach. */
  levels: { z: Float32Array; t: Float32Array; rh: Float32Array }[];
}

/** The volume's heights: this many slices from sea level up to TOP metres. */
export const SLICES = 40;
export const TOP = 12_000;

export interface CloudVolume {
  bbox: AirBox['bbox'];
  nx: number;
  ny: number;
  /** Two bytes per cell and slice, slice by slice: the cover (0 to 255) and how heaped the air makes it (0 sheet, 255 heaps). */
  data: Uint8Array;
  /** Whether any cell holds cloud. */
  any: boolean;
}

/** The column of air at a cell. */
export function columnAt(box: AirBox, i: number, j: number): AirLevel[] {
  const k = Math.min(box.ny - 1, Math.max(0, j)) * box.nx + Math.min(box.nx - 1, Math.max(0, i));
  return box.levels.map((l) => ({ z: l.z[k]!, t: l.t[k]!, rh: l.rh[k]! }));
}

/** The box with every cell's column over the model's own ground there and with its humidity at 2 m (clouds.ts, overGround); two levels longer. */
export function boxOverGround(box: AirBox, ground: ArrayLike<number>, humidity?: ArrayLike<number>): AirBox {
  const cells = box.nx * box.ny;
  const levels = Array.from({ length: box.levels.length + 2 }, () => ({ z: new Float32Array(cells), t: new Float32Array(cells), rh: new Float32Array(cells) }));
  for (let c = 0; c < cells; c++) {
    const col = overGround(columnAt(box, c % box.nx, Math.floor(c / box.nx)), ground[c]!, humidity?.[c]);
    // Every cell needs as many levels as the longest: its lowest one is repeated.
    const spare = levels.length - col.length;
    levels.forEach((l, k) => { const a = col[Math.max(0, k - spare)]!; l.z[c] = a.z; l.t[c] = a.t; l.rh[c] = a.rh; });
  }
  return { ...box, levels };
}

/** The cell holding a place, or null outside the box. */
export function cellAt(box: Pick<AirBox, 'bbox' | 'nx' | 'ny'>, lon: number, lat: number): [number, number] | null {
  const [w, s, e, n] = box.bbox;
  const x = lon < w ? lon + 360 : lon >= e ? lon - 360 : lon;
  const i = Math.floor(((x - w) / (e - w)) * box.nx), j = Math.floor(((lat - s) / (n - s)) * box.ny);
  return i >= 0 && j >= 0 && i < box.nx && j < box.ny ? [i, j] : null;
}

export function makeVolume(box: AirBox): CloudVolume {
  const { nx, ny, levels } = box;
  const cells = nx * ny;
  const data = new Uint8Array(cells * SLICES * 2);
  const step = TOP / SLICES;
  let any = false;
  const L = levels.length;
  const cover = new Float32Array(L);
  for (let c = 0; c < cells; c++) {
    let clouds = false;
    for (let l = 0; l < L; l++) {
      cover[l] = coverAt(levels[l]!.rh[c]!, levels[l]!.t[c]!);
      if (cover[l]! > 0) clouds = true;
    }
    if (!clouds) continue;
    any = true;
    let l = 1;
    for (let s = 0; s < SLICES; s++) {
      const z = (s + 0.5) * step;
      while (l < L - 1 && !(levels[l]!.z[c]! >= z)) l++;
      const z0 = levels[l - 1]!.z[c]!, z1 = levels[l]!.z[c]!;
      if (!(z1 > z0) || z > z1) continue;
      const f = Math.max(0, (z - z0) / (z1 - z0));
      const v = cover[l - 1]! * (1 - f) + cover[l]! * f;
      // °C lost per km climbed: under 4 the air lies in sheets, over 8 it bubbles.
      const lapse = ((levels[l - 1]!.t[c]! - levels[l]!.t[c]!) / (z1 - z0)) * 1000;
      const o = (s * cells + c) * 2;
      data[o] = Math.round(Math.min(1, v) * 255);
      data[o + 1] = Math.round(Math.min(1, Math.max(0, (lapse - 4) / 4)) * 255);
    }
  }
  return { bbox: box.bbox, nx, ny, data, any };
}
