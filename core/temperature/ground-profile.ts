// Temperature by height for a model whose files carry none on pressure levels
// (HRDPS West), from what it publishes near its own ground.
//
// The model has one ground height per cell, smoother than the real mountains.
// The cells round a place lie at many heights, so together they say how the
// temperature changes with height there. The map's colours, the 0 °C and snow
// lines and the pin then read it at the real ground's height, as they do for
// the models that carry levels.
//
// The temperature 40 m above the ground is read, not the one at 2 m: the other
// models' levels are of the air away from the ground, and at 2 m the cold that
// gathers in valleys at night is counted too. Compared on Jan 1, 2027 with
// HRDPS's own levels at four places in BC, every 3 hours for 42 hours, at 100 to
// 1,500 m: from 2 m it came out 1.2 °C too cold (1.8 °C at 600 m), from 40 m
// 0.1 °C too warm.

/** How far above its ground the model's temperature is read (m): the lowest it publishes above 2 m. */
export const AIR_AT = 40;
const vapour = (t: number) => Math.exp((17.625 * t) / (243.04 + t));
/** The humidity (%) at temperature `t`, of air with humidity `rh` at temperature `from`: the same water in it (Magnus). */
export const humidityAt = (rh: number, from: number, t: number): number => Math.min(100, (rh * vapour(from)) / vapour(t));

/** Heights (m) the profile is worked out at: as many as the app's pressure levels (core/vocabulary.ts), closest where BC's ground is. */
export const GROUND_HEIGHTS: readonly number[] = [0, 200, 400, 600, 800, 1000, 1200, 1400, 1650, 1900, 2200, 2600, 3200, 4200];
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

/** A model's cells: where, the height above sea level of its value there (m), temperature (°C) and humidity (%). Not a number: no value. */
export interface GroundCells { lon: ArrayLike<number>; lat: ArrayLike<number>; height: ArrayLike<number>; temp: ArrayLike<number>; rh: ArrayLike<number> | null }

/** One place's profile into the arrays at `at`; false with no cells near. */
function fit(c: GroundCells, lon: number, lat: number, heights: readonly number[], temp: Float32Array, rh: Float32Array | null, at: number): boolean {
  const KNOTS = heights.length;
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
      const d = n.z - heights[k]!;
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
    for (let k = 0; k < KNOTS; k++) { temp[at + k] = t + LAPSE * (heights[k]! - z); if (rh) rh[at + k] = h; }
    return true;
  }
  let below = first;
  for (let k = 0; k < KNOTS; k++) {
    if (Number.isFinite(temp[at + k]!) && k >= first) { below = k; continue; }
    if (k < first || k > last) {
      const end = k < first ? first : last;
      temp[at + k] = temp[at + end]! + LAPSE * (heights[k]! - heights[end]!);
      if (rh) rh[at + k] = rh[at + end]!;
      continue;
    }
    // A height no cell is near, between two that have some.
    let above = k + 1;
    while (!Number.isFinite(temp[at + above]!)) above++;
    const f = (heights[k]! - heights[below]!) / (heights[above]! - heights[below]!);
    temp[at + k] = temp[at + below]! + f * (temp[at + above]! - temp[at + below]!);
    if (rh) rh[at + k] = rh[at + below]! + f * (rh[at + above]! - rh[at + below]!);
    below = k;
  }
  return true;
}

/**
 * Profiles at a lattice of places (rows south to north), packed one
 * place after another, at `heights` above sea level. A place with no cells near (past the model's edge) takes
 * the nearest one's that has some. Null with no cells at all.
 */
export function profilesFromGround(c: GroundCells, lons: number[], lats: number[], heights: readonly number[] = GROUND_HEIGHTS): { lons: number[]; lats: number[]; nl: number; gh: Float32Array; temp: Float32Array; rh: Float32Array | null } | null {
  const KNOTS = heights.length, nx = lons.length, count = nx * lats.length;
  const gh = Float32Array.from({ length: count * KNOTS }, (_, i) => heights[i % KNOTS]!);
  const temp = new Float32Array(count * KNOTS), rh = c.rh ? new Float32Array(count * KNOTS) : null;
  const has = Array.from({ length: count }, (_, n) => fit(c, lons[n % nx]!, lats[Math.floor(n / nx)]!, heights, temp, rh, n * KNOTS));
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
