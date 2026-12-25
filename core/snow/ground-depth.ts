// How deep the snow lies at a place's real height, from a model's one number
// per square and the stations nearby (the Snow layer's starting point).
//
// A square of the model stands for its average height. Snow here follows
// height, so for each square the change of depth with height is worked out
// from the squares around it, and the depth is moved along that line to the
// real ground. Then stations that measure snow nearby pull it towards what
// they read, less with distance and with a difference in height.

/** A model's snow on a grid: depth (m) and the ground's average height (m) per square, rows south to north. */
export interface SnowGrid { bbox: readonly [number, number, number, number]; nx: number; ny: number; depths: Float32Array; heights: Float32Array }

/** A station's snow (cm) at the time the model's grid stands for. */
export interface SnowStation { lat: number; lon: number; elevation: number; cm: number }

/** Squares this near count for the change with height (km). */
const AROUND_KM = 14;
/** Heights nearer each other than this say little about the change with height (m, as a spread). */
const SPREAD_M = 60;
/** The change with height stays between none and this many metres of snow per metre. */
const STEEPEST = 0.004;
/** Depth on real ground is at most this many times the deepest square around, and this much more (m). */
const MOST = 1.6, MOST_MORE = 0.3;
/** How far a station counts: across the ground (km), and in height (m). */
export const STATION_KM = 60, STATION_M = 800;
/** What the model itself weighs beside the stations: higher trusts it more. */
export const MODEL_WEIGHT = 0.6;

export interface DepthField {
  grid: SnowGrid;
  /** Metres of snow per metre of height at each square. */
  slopes: Float32Array;
  /** The deepest square around each square (m). */
  deepest: Float32Array;
  /** Stations, each with how far its reading is from the model there (as a log ratio). */
  stations: (SnowStation & { off: number })[];
}

/** Depths are compared as logs, so a station moves shallow snow by centimetres and deep snow by its share (cm added first). */
const EASE = 0.1;
const asLog = (m: number) => Math.log(m + EASE);

export function depthField(grid: SnowGrid, stations: readonly SnowStation[]): DepthField {
  const { nx, ny, depths, heights, bbox } = grid;
  const lat = (bbox[1] + bbox[3]) / 2;
  const kx = ((bbox[2] - bbox[0]) / nx) * 111.32 * Math.cos((lat * Math.PI) / 180), ky = ((bbox[3] - bbox[1]) / ny) * 111.32;
  const rx = Math.max(1, Math.round(AROUND_KM / kx)), ry = Math.max(1, Math.round(AROUND_KM / ky));
  const slopes = new Float32Array(nx * ny), deepest = new Float32Array(nx * ny);
  // Sums over boxes from running totals: count, h, d, hh, hd.
  const w = nx + 1, sums = Array.from({ length: 5 }, () => new Float64Array(w * (ny + 1)));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const h = heights[j * nx + i]!, d = depths[j * nx + i]!, ok = Number.isFinite(h) && Number.isFinite(d);
    const add = ok ? [1, h, d, h * h, h * d] : [0, 0, 0, 0, 0];
    for (let q = 0; q < 5; q++) { const s = sums[q]!; s[(j + 1) * w + i + 1] = add[q]! + s[j * w + i + 1]! + s[(j + 1) * w + i]! - s[j * w + i]!; }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x0 = Math.max(0, i - rx), x1 = Math.min(nx, i + rx + 1), y0 = Math.max(0, j - ry), y1 = Math.min(ny, j + ry + 1);
    const [n, h, d, hh, hd] = sums.map((s) => s[y1 * w + x1]! - s[y0 * w + x1]! - s[y1 * w + x0]! + s[y0 * w + x0]!) as [number, number, number, number, number];
    const k = j * nx + i;
    if (n >= 6) {
      const spread = hh / n - (h / n) ** 2;
      // The spread added below keeps nearly flat country from inventing a slope.
      slopes[k] = Math.max(0, Math.min(STEEPEST, (hd / n - (h / n) * (d / n)) / (spread + SPREAD_M ** 2)));
    }
    let top = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const v = depths[y * nx + x]!; if (v > top) top = v; }
    deepest[k] = top;
  }
  const f: DepthField = { grid, slopes, deepest, stations: [] };
  f.stations = stations.flatMap((s) => {
    const m = modelDepth(f, s.lon, s.lat, s.elevation);
    return m === null ? [] : [{ ...s, off: asLog(s.cm / 100) - asLog(m) }];
  });
  return f;
}

/** The model's depth (m) moved to height z; null outside its grid. */
export function modelDepth(f: DepthField, lon: number, lat: number, z: number): number | null {
  const { bbox: [w, s, e, n], nx, ny, depths, heights } = f.grid;
  const x = ((lon - w) / (e - w)) * nx - 0.5, y = ((lat - s) / (n - s)) * ny - 0.5;
  if (x < -0.5 || y < -0.5 || x > nx - 0.5 || y > ny - 0.5) return null;
  const i = Math.floor(x), j = Math.floor(y);
  let sum = 0, weight = 0, top = 0;
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const ii = Math.min(nx - 1, Math.max(0, i + a)), jj = Math.min(ny - 1, Math.max(0, j + b)), k = jj * nx + ii;
    const p = (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j);
    const d = depths[k]!, h = heights[k]!;
    if (!(p > 0) || !Number.isFinite(d) || !Number.isFinite(h)) continue;
    // Bare squares stay bare below them; above them the change with height starts from none.
    sum += p * (d + f.slopes[k]! * (z - h));
    top += p * f.deepest[k]!;
    weight += p;
  }
  if (!weight) return null;
  return Math.max(0, Math.min(sum / weight, (top / weight) * MOST + MOST_MORE));
}

/** The depth (m) at a place and height: the model's, pulled towards the stations nearby; null outside the grid. `leaveOut`: a station not to count (for checking). */
export function depthAt(f: DepthField, lon: number, lat: number, z: number, leaveOut?: SnowStation): number | null {
  const m = modelDepth(f, lon, lat, z);
  if (m === null || !f.stations.length) return m;
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  let sum = 0, weight = MODEL_WEIGHT;
  for (const s of f.stations) {
    if (leaveOut && s.lat === leaveOut.lat && s.lon === leaveOut.lon) continue;
    const far = (((s.lat - lat) * 111.32) ** 2 + ((s.lon - lon) * kx) ** 2) / STATION_KM ** 2 + ((s.elevation - z) / STATION_M) ** 2;
    if (far > 9) continue;
    const p = Math.exp(-far);
    sum += p * s.off; weight += p;
  }
  return Math.max(0, Math.exp(asLog(m) + sum / weight) - EASE);
}
