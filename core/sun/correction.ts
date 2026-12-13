// The corrected UV index (Kaden, Dec 13, 2026): the model's UV, then separate
// factors for what the model cannot see, each shown with its reason. Pure.
//
// The structure is the German weather service's (DWD): a modelled UV value
// multiplied by separate factors for height and snow (Staiger & Koepke 2005,
// "UV Index forecasting on a global scale", Meteorologische Zeitschrift 14).
//
// - Height: +10% per 1,000 m. Under a clear sky with no snow, erythemal UV in
//   the Swiss Alps rose 10.7% per 1,000 m over four years of measurements at
//   three heights (Schmucki & Philipona 2002, Optical Engineering 41); reviews
//   give 5–11% per km, and the WHO uses 10%. Applied only to the gap between
//   the place and the model's own (smoothed) ground: the model already counts
//   its own height. Below the model's ground it lowers the value the same way.
// - Snow: up to +25% when the land around is all white. At Hoher Sonnblick
//   (3,106 m) a snow line down in the valleys raised clear-sky UV by 22–26%
//   (Rengarajan et al.); wider, whiter places reach 50% (Antarctica). The share
//   counted is the land within about 10 km with at least 5 cm of snow, since
//   the reflected light comes back down from the sky over that distance.
//   Forest hiding the snow and old snow reflecting less are not counted.
// - Where the snow is: the models give one snow depth per cell (HRDPS 2.5 km,
//   GFS 13 km), for the cell's average height, so a valley and the ridge above
//   it share one number. Snow on BC mountains mostly follows height, so the
//   cells around (about 20 km) give a local snow line, the height that best
//   splits the white cells from the bare ones, and the real terrain decides
//   which ground is above it (Kaden, Dec 13, 2026).

/** Per 1,000 m of height above the model's own ground. */
export const HEIGHT_PER_KM = 0.10;
/** With all the land around under snow. */
export const SNOW_FULL = 0.25;
/** Snow depth (m) from which the ground counts as white. */
export const SNOW_MIN_DEPTH = 0.05;
/** The height factor stays within this range (a pin far below or above the model's ground). */
const HEIGHT_RANGE: [number, number] = [0.8, 1.4];

/** The factor for standing `gap` metres above (or, negative, below) the model's ground. */
export function heightFactor(gap: number): number {
  return Math.min(HEIGHT_RANGE[1], Math.max(HEIGHT_RANGE[0], 1 + (HEIGHT_PER_KM * gap) / 1000));
}

/** The factor for a share (0..1) of the land around being under snow. */
export function snowFactor(share: number): number {
  return 1 + SNOW_FULL * Math.min(1, Math.max(0, share));
}

/**
 * The local snow line from model cells: the height that best splits the cells
 * with snow (at least 5 cm) from those without, fewest cells on the wrong side.
 * −Infinity when every cell is white, Infinity when none is; null with no data.
 */
export function snowLine(heights: ArrayLike<number>, depths: ArrayLike<number>): number | null {
  const cells: [number, boolean][] = [];
  for (let i = 0; i < depths.length; i++) {
    const h = heights[i]!, d = depths[i]!;
    if (Number.isFinite(h) && Number.isFinite(d)) cells.push([h, d >= SNOW_MIN_DEPTH]);
  }
  if (!cells.length) return null;
  cells.sort((a, b) => a[0] - b[0]);
  const n = cells.length;
  const whites = cells.reduce((k, c) => k + (c[1] ? 1 : 0), 0);
  // Splitting before cell k: white cells below it and bare cells from it on are wrong.
  let best = 0, bestWrong = n - whites, whiteBelow = 0;
  for (let k = 1; k <= n; k++) {
    if (cells[k - 1]![1]) whiteBelow++;
    const bareAbove = (n - k) - (whites - whiteBelow);
    const wrong = whiteBelow + bareAbove;
    if (wrong < bestWrong) { best = k; bestWrong = wrong; }
  }
  if (best === 0) return -Infinity;
  if (best === n) return Infinity;
  return (cells[best - 1]![0] + cells[best]![0]) / 2;
}

export interface UvBreakdown {
  /** The model's UV. */
  model: number;
  /** Metres above the model's ground (negative below), or null when a height is not known yet. */
  gap: number | null;
  height: number;
  /** Share of the land around under snow, or null when not known. */
  snow: number | null;
  snowF: number;
  /** The predicted UV: the model's, times each factor. */
  total: number;
}

export function breakdown(model: number, gap: number | null, snow: number | null): UvBreakdown {
  const height = gap === null ? 1 : heightFactor(gap);
  const snowF = snow === null ? 1 : snowFactor(snow);
  return { model, gap, height, snow, snowF, total: model * height * snowF };
}

/**
 * The mean of a grid of heights over a square window around each cell (the
 * model's smoothed ground, from the real terrain): `r` cells either side.
 * Rows run in any order; NaN cells are left out of the mean.
 */
export function boxMean(data: ArrayLike<number>, w: number, h: number, rx: number, ry: number): Float32Array {
  // Summed-area tables of the values and of how many are present.
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  const cnt = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rc = 0;
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x]!;
      if (Number.isFinite(v)) { rs += v; rc++; }
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1]! + rs;
      cnt[(y + 1) * W + x + 1] = cnt[y * W + x + 1]! + rc;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - ry), y1 = Math.min(h, y + ry + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rx), x1 = Math.min(w, x + rx + 1);
      const s = sum[y1 * W + x1]! - sum[y0 * W + x1]! - sum[y1 * W + x0]! + sum[y0 * W + x0]!;
      const c = cnt[y1 * W + x1]! - cnt[y0 * W + x1]! - cnt[y1 * W + x0]! + cnt[y0 * W + x0]!;
      out[y * w + x] = c ? s / c : NaN;
    }
  }
  return out;
}

/** Cells either side for a distance on a grid of cells `cellKm` across. */
const reach = (km: number, cellKm: number) => Math.max(0, Math.round(km / cellKm));

/** Half a GFS cell: the model's ground is the terrain averaged over 13 km. */
const MODEL_HALF_KM = 6.5;
/** Reflected light comes back down from about this far. */
const SNOW_REACH_KM = 10;
/** The snow line is worked out over blocks about this wide. */
const SNOW_BLOCK_KM = 20;

export interface CorrectedGrid {
  /** The model's smoothed ground under each cell (m). */
  ground: Float32Array;
  /** The local snow line for each cell (m; ±Infinity: all white or none), NaN with no snow data. */
  line: Float32Array;
  /** Share of the land within about 10 km above the snow line, NaN with no snow data. */
  share: Float32Array;
  /** The predicted UV. */
  uv: Float32Array;
}

/**
 * The corrected UV over a regular grid: each cell's model UV times the height
 * factor (the cell's terrain height against the model's smoothed ground) and
 * the snow factor (the land around above the local snow line). `heights` is
 * the real terrain at each cell, `depths` the model's snow depth (m) at each
 * cell, or null when none is known (no snow factor). Any row order.
 */
export function correctGrid(uv: ArrayLike<number>, heights: ArrayLike<number>, depths: ArrayLike<number> | null, nx: number, ny: number, cellKmX: number, cellKmY: number): CorrectedGrid {
  const n = nx * ny;
  const ground = boxMean(heights, nx, ny, reach(MODEL_HALF_KM, cellKmX), reach(MODEL_HALF_KM, cellKmY));
  const line = new Float32Array(n).fill(NaN);
  const share = new Float32Array(n).fill(NaN);
  if (depths) {
    const bx = Math.max(1, reach(SNOW_BLOCK_KM, cellKmX)), by = Math.max(1, reach(SNOW_BLOCK_KM, cellKmY));
    for (let y0 = 0; y0 < ny; y0 += by) {
      for (let x0 = 0; x0 < nx; x0 += bx) {
        const hs: number[] = [], ds: number[] = [];
        for (let y = y0; y < Math.min(ny, y0 + by); y++) for (let x = x0; x < Math.min(nx, x0 + bx); x++) { hs.push(heights[y * nx + x]!); ds.push(depths[y * nx + x]!); }
        const l = snowLine(hs, ds);
        if (l === null) continue;
        for (let y = y0; y < Math.min(ny, y0 + by); y++) for (let x = x0; x < Math.min(nx, x0 + bx); x++) line[y * nx + x] = l;
      }
    }
    const white = new Float32Array(n);
    for (let i = 0; i < n; i++) white[i] = Number.isNaN(line[i]!) || !Number.isFinite(heights[i]!) ? NaN : heights[i]! >= line[i]! ? 1 : 0;
    share.set(boxMean(white, nx, ny, reach(SNOW_REACH_KM, cellKmX), reach(SNOW_REACH_KM, cellKmY)));
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = uv[i]!;
    if (!Number.isFinite(u)) { out[i] = NaN; continue; }
    const h = heights[i]!;
    const hf = Number.isFinite(h) && Number.isFinite(ground[i]!) ? heightFactor(h - ground[i]!) : 1;
    const sf = Number.isFinite(share[i]!) ? snowFactor(share[i]!) : 1;
    out[i] = u * hf * sf;
  }
  return { ground, line, share, uv: out };
}
