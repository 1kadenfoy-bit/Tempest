// The snow line from place to place (the map's white ground, app/map/snow.ts):
// the height that best splits white ground from bare, from the forecast's snow
// depths around a place and the stations nearby that measure snow.
//
// Checked Dec 24, 2026 against 83 stations in BC, each left out in turn: right
// at about 19 in 20, the forecast alone and with stations alike. Where stations
// disagree with the forecast they moved the line hundreds of metres (Hope,
// Lillooet, Pemberton), and the misses that were left were nearer the line.
import { SNOW_MIN_DEPTH } from '../sun/correction';

/** How far the forecast's squares count, in km. */
export const CELLS_KM = 25;
/** A station counts fully beside it, and fades over about this many km. */
const STATION_KM = 40;
/** Stations further off are not read. */
export const STATIONS_REACH_KM = 90;
/** What one station weighs, with all the forecast's squares together as 1: one faulty sensor cannot move the line far alone. */
const STATION_WEIGHT = 0.3;
/** Less than this (cm) and more than none may be a sensor's own drift, or patches: it says neither white nor bare. */
const TRACE_CM = 1;
/**
 * Where every square is white the line is somewhere under the lowest, and where none is, somewhere over the highest:
 * put this far off, clear of the ground there without pulling the places beside it along.
 */
const CLEAR_M = 250;

/** Forecast squares: where, the ground's mean height (m) and the snow on it (m). */
export interface SnowCells { lat: ArrayLike<number>; lon: ArrayLike<number>; heights: ArrayLike<number>; depths: ArrayLike<number> }
/** A station's snow depth (cm), and how much it still says about the day (1 on the day it measured). */
export interface SnowReading { lat: number; lon: number; elevation: number; cm: number; trust: number }

/**
 * The height that splits white from bare with the least weight on the wrong
 * side. −Infinity when nothing should be bare, Infinity when nothing should be white; null with nothing to go by.
 */
export function splitHeight(marks: readonly { height: number; white: boolean; weight: number }[]): number | null {
  if (!marks.length) return null;
  const by = [...marks].sort((a, b) => a.height - b.height);
  let wrong = by.reduce((s, m) => s + (m.white ? 0 : m.weight), 0);
  let best = 0, least = wrong;
  for (let k = 1; k <= by.length; k++) {
    wrong += by[k - 1]!.white ? by[k - 1]!.weight : -by[k - 1]!.weight;
    if (wrong < least - 1e-9) { best = k; least = wrong; }
  }
  if (best === 0) return -Infinity;
  if (best === by.length) return Infinity;
  return (by[best - 1]!.height + by[best]!.height) / 2;
}

/** Without the forecast, stations speak for a place only with this many of them nearby. */
const STATIONS_ALONE = 3;

/**
 * The snow line at a place (m), always a number so places can be blended. With `cells` null, from the stations alone:
 * a first guess while the forecast is on its way. Null with too little to go by.
 */
export function snowLineAt(lat: number, lon: number, cells: SnowCells | null, stations: readonly SnowReading[]): number | null {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const away = (la: number, lo: number) => Math.hypot((la - lat) * 111.32, (lo - lon) * kx);
  const marks: { height: number; white: boolean; weight: number }[] = [];
  let low = Infinity, high = -Infinity;
  for (let i = 0; cells && i < cells.depths.length; i++) {
    const h = cells.heights[i]!, d = cells.depths[i]!;
    if (!Number.isFinite(h) || !Number.isFinite(d) || away(cells.lat[i]!, cells.lon[i]!) > CELLS_KM) continue;
    marks.push({ height: h, white: d >= SNOW_MIN_DEPTH, weight: 1 });
    low = Math.min(low, h); high = Math.max(high, h);
  }
  if (cells && !marks.length) return null;
  for (const m of marks) m.weight = 1 / marks.length;
  for (const s of stations) {
    const km = away(s.lat, s.lon);
    if (km > STATIONS_REACH_KM || s.trust <= 0) continue;
    const white = s.cm >= SNOW_MIN_DEPTH * 100;
    if (!white && s.cm >= TRACE_CM) continue;
    marks.push({ height: s.elevation, white, weight: STATION_WEIGHT * s.trust * Math.exp(-((km / STATION_KM) ** 2)) });
    if (!cells) { low = Math.min(low, s.elevation); high = Math.max(high, s.elevation); }
  }
  if (!cells && marks.length < STATIONS_ALONE) return null;
  const line = splitHeight(marks)!;
  return Math.min(high + CLEAR_M, Math.max(low - CLEAR_M, line));
}

/** Snow lines (m) on an even grid of places, rows south to north; NaN where none is known. */
export interface LineGrid { west: number; south: number; step: number; nx: number; ny: number; lines: Float32Array }

/** A regular grid of forecast squares, rows south to north, `step` degrees apart both ways. */
export interface WideCells { west: number; south: number; step: number; nx: number; ny: number; heights: Float32Array; depths: Float32Array }

/**
 * The lines over a whole country, for the map seen from far off: from the forecast alone, a place on every second
 * square each way, each from the squares within CELLS_KM of it as close in (always the nearest nine at least).
 */
export function wideLines(c: WideCells): LineGrid {
  const nx = Math.floor((c.nx - 1) / 2) + 1, ny = Math.floor((c.ny - 1) / 2) + 1, lines = new Float32Array(nx * ny);
  const south = c.south + c.step / 2, west = c.west + c.step / 2;
  for (let j = 0; j < ny; j++) {
    const lat = south + 2 * j * c.step, kx = 111.32 * Math.cos((lat * Math.PI) / 180), up = Math.max(1, Math.floor(CELLS_KM / 111.32 / c.step)), along = Math.max(1, Math.floor(CELLS_KM / kx / c.step));
    for (let i = 0; i < nx; i++) {
      const marks: { height: number; white: boolean; weight: number }[] = [];
      let low = Infinity, high = -Infinity;
      for (let y = Math.max(0, 2 * j - up); y <= Math.min(c.ny - 1, 2 * j + up); y++) for (let x = Math.max(0, 2 * i - along); x <= Math.min(c.nx - 1, 2 * i + along); x++) {
        const h = c.heights[y * c.nx + x]!, d = c.depths[y * c.nx + x]!;
        if (!Number.isFinite(h) || !Number.isFinite(d)) continue;
        marks.push({ height: h, white: d >= SNOW_MIN_DEPTH, weight: 1 });
        low = Math.min(low, h); high = Math.max(high, h);
      }
      const line = splitHeight(marks);
      lines[j * nx + i] = line === null ? NaN : Math.min(high + CLEAR_M, Math.max(low - CLEAR_M, line));
    }
  }
  return { west, south, step: 2 * c.step, nx, ny, lines };
}

/** The line at a place, blended between the grid's four around it; NaN where none is known. */
export function lineOn(g: LineGrid, lon: number, lat: number): number {
  const x = Math.min(g.nx - 1, Math.max(0, (lon - g.west) / g.step)), y = Math.min(g.ny - 1, Math.max(0, (lat - g.south) / g.step));
  const i = Math.min(g.nx - 2, Math.floor(x)), j = Math.min(g.ny - 2, Math.floor(y)), u = x - i, v = y - j;
  let sum = 0, weight = 0;
  for (const [k, w] of [[j * g.nx + i, (1 - u) * (1 - v)], [j * g.nx + i + 1, u * (1 - v)], [(j + 1) * g.nx + i, (1 - u) * v], [(j + 1) * g.nx + i + 1, u * v]] as const) {
    const l = g.lines[k]!;
    if (w > 0 && Number.isFinite(l)) { sum += w * l; weight += w; }
  }
  return weight ? sum / weight : NaN;
}

const DAY_MS = 86_400_000;
/** Readings are at most this old at the end of the day they stand for. */
const FRESH_MS = 36 * 3_600_000;

/**
 * What a station says about the day from `dayStart`: the middle of its last few
 * readings of that day, or for a day to come its newest, counting half as much
 * for each day ahead. Null without a reading fresh enough.
 */
export function readingFor(observations: readonly { time: Date; snowDepth: number | null }[], dayStart: number, now: number): { cm: number; trust: number } | null {
  const until = Math.min(now, dayStart + DAY_MS);
  const got = observations.filter((o) => o.snowDepth !== null && o.snowDepth >= 0 && o.time.getTime() <= until && until - o.time.getTime() < FRESH_MS)
    .sort((a, b) => b.time.getTime() - a.time.getTime()).slice(0, 5).map((o) => o.snowDepth!).sort((a, b) => a - b);
  if (!got.length) return null;
  const ahead = Math.max(0, Math.ceil((dayStart - now) / DAY_MS));
  return { cm: got[Math.floor(got.length / 2)]!, trust: 0.5 ** ahead };
}
