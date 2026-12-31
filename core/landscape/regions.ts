// Which of seven landscapes a place in Canada belongs to, and its season
// (Kaden, Dec 24 2026: coastal rainforest, dry interior, high alpine, northern
// spruce, leafy forest, prairie and Arctic tundra, each where it really is).
//
// The areas are the world's ecoregions (RESOLVE 2017), sorted into the seven
// and drawn on a grid of a tenth of a degree (public/landscape/regions.bin,
// tools/build-landscapes.mjs). What stands on the ground inside an area comes
// from the land cover map (core/landscape/plants.ts).
import { bandsAt } from '../elevation/bands';

/** In the grid's own numbers; 0 is nowhere (the open sea, and countries without a land cover map yet). */
export const COAST = 1, DRY = 2, MOUNTAINS = 3, NORTH = 4, LEAFY = 5, PRAIRIE = 6, ARCTIC = 7;
export const REGIONS = 8;

export interface RegionGrid { west: number; north: number; perDegree: number; nx: number; ny: number; cells: Uint8Array }

const HEAD = 12;
/**
 * The file: west and north edge (degrees), cells to a degree, columns and rows, one spare, two bytes each; then runs of
 * one landscape, row by row from the north-west: its number in the low three bits and the run's length above them, or
 * 31 there and the length in the next two bytes.
 */
export function readRegions(file: ArrayBuffer): RegionGrid {
  const v = new DataView(file), nx = v.getUint16(6, true), ny = v.getUint16(8, true), cells = new Uint8Array(nx * ny);
  let at = 0, p = HEAD;
  while (p < file.byteLength && at < cells.length) {
    const b = v.getUint8(p++);
    let run = b >> 3;
    if (run === 31) { run = v.getUint16(p, true); p += 2; }
    cells.fill(b & 7, at, at + run);
    at += run;
  }
  if (at !== cells.length || p !== file.byteLength) throw new Error('landscapes: the runs do not fill the grid');
  return { west: v.getInt16(0, true), north: v.getInt16(2, true), perDegree: v.getUint16(4, true), nx, ny, cells };
}

/**
 * How much of each landscape a place has, 0 to 1 each, into `out`: blended between the four cells around it, so one
 * hands over to the next across some ten kilometres. Returns false where there is none.
 */
export function regionShares(g: RegionGrid, lon: number, lat: number, out: Float32Array): boolean {
  out.fill(0);
  const x = (lon - g.west) * g.perDegree - 0.5, y = (g.north - lat) * g.perDegree - 0.5, i = Math.floor(x), j = Math.floor(y);
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const a = i + (k & 1), b = j + (k >> 1);
    if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
    const r = g.cells[b * g.nx + a]!, share = (k & 1 ? x - i : 1 - x + i) * (k >> 1 ? y - j : 1 - y + j);
    if (r) { out[r]! += share; sum += share; }
  }
  if (sum <= 0) return false;
  for (let r = 1; r < REGIONS; r++) out[r]! /= sum;
  return true;
}

/** Where the trees stop (m): the app's typical figures for the western mountains; further east the land cover alone tells. */
export const treelineAt = (lat: number, lon: number): number => (lon < -113 ? bandsAt(lat, lon).alpineBottom : 9000);

/** The landscape a place has most of, or 0. */
export function regionAt(g: RegionGrid, lon: number, lat: number): number {
  const shares = new Float32Array(REGIONS);
  return regionShares(g, lon, lat, shares) ? shares.indexOf(Math.max(...shares)) : 0;
}

/** How far below the treeline the snow still lies in a picked spring (m): a typical late April or May, not a forecast. */
const SPRING_SNOW_BELOW_M = 300;
/** The height (m) the snow has melted back to in a picked spring, or null where no mountains reach above the trees. */
export function springSnowLine(lat: number, lon: number): number | null {
  const treeline = treelineAt(lat, lon);
  return treeline >= 9000 ? null : treeline - SPRING_SNOW_BELOW_M;
}

export type Season = 'spring' | 'summer' | 'fall' | 'winter';
/** The season's look: `turn`, how far the leaves are from summer's green, 0 to 1: just out in spring, or turned in fall. */
export interface Look { season: Season; turn: number }

/** Month and day as one number, 1 Jan = 1.0, 15 Sep = 9.5: when leaves come out, are in full summer green, begin to turn, and are down. Typical dates, not a forecast. */
const DATES: Record<number, readonly [out: number, green: number, turning: number, down: number]> = {
  [COAST]: [4.6, 6.0, 10.1, 11.4],
  [DRY]: [4.8, 6.1, 9.8, 11.1],
  [MOUNTAINS]: [6.0, 7.1, 9.4, 10.6],
  [NORTH]: [5.8, 6.9, 9.1, 10.3],
  [LEAFY]: [5.3, 6.4, 9.8, 11.1],
  [PRAIRIE]: [5.4, 6.6, 9.3, 10.5],
  [ARCTIC]: [6.6, 7.4, 8.6, 9.8],
};
/** Leaves take this long to turn, in months. */
const TURNING = 0.5;

/** How a landscape looks on a day; a landscape not known looks like the mountains. */
export function lookOn(region: number, day: Date): Look {
  const at = day.getMonth() + 1 + (day.getDate() - 1) / 31, [out, green, turning, down] = DATES[region] ?? DATES[MOUNTAINS]!;
  if (at < out || at >= down) return { season: 'winter', turn: 1 };
  if (at < green) return { season: 'spring', turn: (green - at) / (green - out) };
  return at < turning ? { season: 'summer', turn: 0 } : { season: 'fall', turn: Math.min(1, (at - turning) / TURNING) };
}
/** The look of a season picked by hand: spring at its freshest, fall at its brightest. */
export const lookOf = (season: Season): Look => ({ season, turn: season === 'summer' ? 0 : 1 });
