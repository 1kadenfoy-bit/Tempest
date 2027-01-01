// Temperature by height worked out from a model's 2 m values alone, for the
// models whose files carry none on pressure levels (HRDPS West, ECMWF IFS).
//
// A model's 2 m temperature belongs to the model's own ground: one height per
// cell, smoother than the real mountains. The cells round a place lie at many
// heights, so together they say how the temperature changes with height there.
// The 0 °C and snow lines are then read at the real ground's height, as they
// are for the models that do carry levels (app/map/freezing-line.ts).
import { mercX, mercY } from '../geo/mercator';

/** Heights (m) the profile is worked out at. */
const KNOT_M = 200;
const KNOTS = 31;
/** How far round a place its cells count (km), and how fast they fade with distance. */
const REACH_KM = 40;
const FADE_KM = 18;
/** How fast a cell fades with its height above or below a knot (m), and the furthest that counts. */
const FADE_M = 200;
const FURTHEST_M = 500;
/** A knot needs this much weight of cells near its height; past the last that has it the profile carries on. */
const LEAST = 0.5;
/** Above the highest and below the lowest cells: the standard atmosphere's fall, °C per metre. */
const LAPSE = -0.0065;
/** The steepest change with height read from the cells, °C per metre either way. */
const STEEPEST = 0.01;

/** A model's cells: where, the mean real ground under each (m), 2 m temperature (°C) and humidity (%). Not a number: no value. */
export interface GroundCells { lon: ArrayLike<number>; lat: ArrayLike<number>; height: ArrayLike<number>; temp: ArrayLike<number>; rh: ArrayLike<number> | null }

/** Heights over a box: Web Mercator, rows north to south (app/map/elevation.ts's Mosaic). */
interface HeightRaster { merc: [number, number, number, number]; width: number; height: number; data: ArrayLike<number> }

/** The mean ground height over a square `km` wide round a place (7 × 7 samples, sea as 0); not a number where the raster does not hold all of it. */
export function meanGround(m: HeightRaster, lon: number, lat: number, km: number): number {
  const [x0, y0, x1, y1] = m.merc;
  const dLat = km / 111.32, dLon = dLat / Math.cos((lat * Math.PI) / 180);
  let sum = 0;
  for (let a = 0; a < 7; a++) {
    const y = Math.floor(((mercY(lat + ((a + 0.5) / 7 - 0.5) * dLat) - y0) / (y1 - y0)) * m.height);
    if (y < 0 || y >= m.height) return NaN;
    for (let b = 0; b < 7; b++) {
      const x = Math.floor(((mercX(lon + ((b + 0.5) / 7 - 0.5) * dLon) - x0) / (x1 - x0)) * m.width);
      if (x < 0 || x >= m.width) return NaN;
      sum += Math.max(0, m.data[y * m.width + x]!);
    }
  }
  return sum / 49;
}

/** One place's profile into the arrays at `at`; false with no cells near. */
function fit(c: GroundCells, lon: number, lat: number, temp: Float32Array, rh: Float32Array | null, at: number): boolean {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const near: { z: number; t: number; h: number; w: number }[] = [];
  for (let i = 0; i < c.temp.length; i++) {
    const dy = (c.lat[i]! - lat) * 111.32;
    if (Math.abs(dy) > REACH_KM) continue;
    const km = Math.hypot(dy, (c.lon[i]! - lon) * kx);
    if (km > REACH_KM) continue;
    const z = c.height[i]!, t = c.temp[i]!, h = c.rh ? c.rh[i]! : 0;
    if (Number.isFinite(z + t + h)) near.push({ z, t, h, w: Math.exp(-((km / FADE_KM) ** 2)) });
  }
  if (!near.length) return false;
  let first = -1, last = -1;
  for (let k = 0; k < KNOTS; k++) {
    let w = 0, z = 0, t = 0, h = 0, zz = 0, zt = 0;
    for (const n of near) {
      const d = n.z - k * KNOT_M;
      if (Math.abs(d) > FURTHEST_M) continue;
      const v = n.w * Math.exp(-((d / FADE_M) ** 2));
      w += v; z += v * d; t += v * n.t; h += v * n.h; zz += v * d * d; zt += v * d * n.t;
    }
    if (w < LEAST) { temp[at + k] = NaN; continue; }
    z /= w; t /= w;
    const spread = zz / w - z * z;
    // A straight line through the cells near this height, read at the height itself.
    const slope = spread > 30 ** 2 ? Math.max(-STEEPEST, Math.min(STEEPEST, (zt / w - z * t) / spread)) : LAPSE;
    temp[at + k] = t - slope * z;
    if (rh) rh[at + k] = h / w;
    if (first < 0) first = k;
    last = k;
  }
  if (first < 0) {
    // Too few cells at any one height (the edge of the model): their mean, and the standard fall.
    const w = near.reduce((s, n) => s + n.w, 0), mean = (f: (n: (typeof near)[number]) => number) => near.reduce((s, n) => s + n.w * f(n), 0) / w;
    const z = mean((n) => n.z), t = mean((n) => n.t), h = mean((n) => n.h);
    for (let k = 0; k < KNOTS; k++) { temp[at + k] = t + LAPSE * (k * KNOT_M - z); if (rh) rh[at + k] = h; }
    return true;
  }
  let below = first;
  for (let k = 0; k < KNOTS; k++) {
    if (Number.isFinite(temp[at + k]!) && k >= first) { below = k; continue; }
    if (k < first || k > last) {
      const end = k < first ? first : last;
      temp[at + k] = temp[at + end]! + LAPSE * (k - end) * KNOT_M;
      if (rh) rh[at + k] = rh[at + end]!;
      continue;
    }
    // A height no cell is near, between two that have some.
    let above = k + 1;
    while (!Number.isFinite(temp[at + above]!)) above++;
    const f = (k - below) / (above - below);
    temp[at + k] = temp[at + below]! + f * (temp[at + above]! - temp[at + below]!);
    if (rh) rh[at + k] = rh[at + below]! + f * (rh[at + above]! - rh[at + below]!);
    below = k;
  }
  return true;
}

/**
 * Profiles at a lattice of places (rows south to north), packed as the lines'
 * worker reads them. A place with no cells near (past the model's edge) takes
 * the nearest one's that has some. Null with no cells at all.
 */
export function profilesFromGround(c: GroundCells, lons: number[], lats: number[]): { lons: number[]; lats: number[]; nl: number; gh: Float32Array; temp: Float32Array; rh: Float32Array | null } | null {
  const nx = lons.length, count = nx * lats.length;
  const gh = Float32Array.from({ length: count * KNOTS }, (_, i) => (i % KNOTS) * KNOT_M);
  const temp = new Float32Array(count * KNOTS), rh = c.rh ? new Float32Array(count * KNOTS) : null;
  const has = Array.from({ length: count }, (_, n) => fit(c, lons[n % nx]!, lats[Math.floor(n / nx)]!, temp, rh, n * KNOTS));
  const known = has.flatMap((h, n) => (h ? [n] : []));
  if (!known.length) return null;
  for (let n = 0; n < count; n++) {
    if (has[n]) continue;
    const away = (k: number) => Math.hypot((k % nx) - (n % nx), Math.floor(k / nx) - Math.floor(n / nx));
    const from = known.reduce((a, b) => (away(b) < away(a) ? b : a));
    temp.copyWithin(n * KNOTS, from * KNOTS, (from + 1) * KNOTS);
    rh?.copyWithin(n * KNOTS, from * KNOTS, (from + 1) * KNOTS);
  }
  return { lons, lats, nl: KNOTS, gh, temp, rh };
}
