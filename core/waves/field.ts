// Waves over a box of the map: a model's squares carried a little way in over
// its missing coast, and one picture made from the sources that reach a view.
// Pure numbers, no UI.
import { madeByWind, openWater, WAYS, wet, type WaterGrid, type Wind } from './growth';

/** Waves on even squares of longitude and latitude, rows south to north; not a number where there are none. */
export interface WaveGrid {
  bbox: readonly [number, number, number, number]; nx: number; ny: number;
  /** Height (m), period (s), and the way they run: parts towards the east and north. */
  h: Float32Array; t: Float32Array; e: Float32Array; n: Float32Array;
}
/** The same, carried in over the coast: how far each square is from the model's own water (squares; −1: too far). */
export interface Filled extends WaveGrid {
  off: Int16Array; km: number;
  /** Boxes where this model alone speaks: water it does not reach there is an inlet, not another model's sea. */
  alone?: readonly (readonly [number, number, number, number])[] | undefined;
  /** It stands in for a grid on its way and may end inside the picture: towards its edge it gives way to the next one. */
  standIn?: boolean | undefined;
}

const RAD = Math.PI / 180;
export const kmOf = (g: Pick<WaveGrid, 'bbox' | 'ny'>): number => ((g.bbox[3] - g.bbox[1]) / g.ny) * 111.2;

/** Fills squares without waves from the ones beside them, ring by ring, up to `most` rings out. */
export function carryIn(g: WaveGrid, most: number): Filled {
  const { nx, ny } = g, h = Float32Array.from(g.h), t = Float32Array.from(g.t), e = Float32Array.from(g.e), n = Float32Array.from(g.n), off = new Int16Array(nx * ny).fill(-1);
  let ring: number[] = [];
  for (let k = 0; k < off.length; k++) if (Number.isFinite(h[k]!) && Number.isFinite(t[k]!) && Number.isFinite(e[k]!)) off[k] = 0;
  const near = (k: number, f: (q: number) => void) => {
    const i = k % nx, j = (k - i) / nx;
    for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (a !== i || b !== j) f(b * nx + a);
  };
  const seen = new Uint8Array(nx * ny);
  for (let k = 0; k < off.length; k++) if (off[k] === 0) near(k, (q) => { if (off[q]! < 0 && !seen[q]) { seen[q] = 1; ring.push(q); } });
  for (let r = 1; r <= most && ring.length; r++) {
    const next: number[] = [];
    for (const k of ring) {
      let c = 0, sh = 0, st = 0, se = 0, sn = 0;
      near(k, (q) => { if (off[q]! >= 0 && off[q]! < r) { c++; sh += h[q]!; st += t[q]!; se += e[q]!; sn += n[q]!; } });
      h[k] = sh / c; t[k] = st / c; e[k] = se / c; n[k] = sn / c;
    }
    for (const k of ring) off[k] = r;
    for (const k of ring) near(k, (q) => { if (off[q]! < 0 && !seen[q]) { seen[q] = 1; next.push(q); } });
    ring = next;
  }
  for (let k = 0; k < off.length; k++) if (off[k]! < 0) h[k] = t[k] = e[k] = n[k] = NaN;
  return { bbox: g.bbox, nx, ny, h, t, e, n, off, km: kmOf(g) };
}

/** Waves at a place: height, period, the way they run (east, north), and how far the model's own water is (km). */
export interface Sample { h: number; t: number; e: number; n: number; km: number }
/** Reads a filled grid between its squares into `out`; false where it has none. A place may be a turn round the world away. */
export function read(g: Filled, lon: number, lat: number, out: Sample): boolean {
  const [w, s, e, n] = g.bbox, x0 = lon - 360 * Math.floor((lon - w) / 360);
  if (x0 > e || lat < s || lat > n) return false;
  const x = ((x0 - w) / (e - w)) * g.nx - 0.5, y = ((lat - s) / (n - s)) * g.ny - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  let c = 0, h = 0, t = 0, ue = 0, un = 0, off = 0;
  for (let k = 0; k < 4; k++) {
    const a = k & 1, b = k >> 1, q = Math.min(g.ny - 1, Math.max(0, j + b)) * g.nx + Math.min(g.nx - 1, Math.max(0, i + a)), o = g.off[q]!;
    if (o < 0) continue;
    const m = (a ? fx : 1 - fx) * (b ? fy : 1 - fy);
    c += m; h += m * g.h[q]!; t += m * g.t[q]!; ue += m * g.e[q]!; un += m * g.n[q]!; off += m * o;
  }
  if (c < 0.01) return false;
  out.h = h / c; out.t = t / c; out.e = ue / c; out.n = un / c; out.km = (off / c) * g.km;
  return true;
}

/** The share of a grid along each edge over which a stand-in gives way. */
const GIVES_WAY = 0.15;
/** How much of a stand-in's waves count at a place, 0 at its edge to 1. */
function standing({ bbox: [w, s, e, n] }: Filled, lon: number, lat: number): number {
  const x = (lon - 360 * Math.floor((lon - w) / 360) - w) / (e - w), y = (lat - s) / (n - s), k = Math.min(1, Math.max(0, Math.min(x, 1 - x, y, 1 - y) / GIVES_WAY));
  return k * k * (3 - 2 * k);
}

/** Up to here from a model's own water its waves stand (km), and from there to the second they give way to the wind's. */
export const MODEL_TO = 4, WIND_FROM = 10;
/** How much of the waves this far from a model's own water are the model's, 0 to 1. A coarse model reaches a square or so further. */
export function modelShare(km: number, squareKm: number): number {
  const a = Math.max(MODEL_TO, squareKm * 1.5), b = Math.max(WIND_FROM, squareKm * 2.6), x = Math.min(1, Math.max(0, (km - a) / (b - a)));
  return 1 - x * x * (3 - 2 * x);
}

/** The Great Lakes are in the wave models; every other lake is worked out from the wind. */
export const greatLakes = (lon: number, lat: number): boolean => lon > -92.5 && lon < -75.8 && lat > 41 && lat < 49.1;

/** The water round a view as the wind sees it: open water of every kind, and which of it is fresh, on Web Mercator squares. */
export interface Lakes { merc: readonly [number, number, number, number]; water: WaterGrid; fresh: Uint8Array }

/** Open water each way for every square of a box that may need it, kept while the hours change. */
export interface Openings { bbox: readonly [number, number, number, number]; nx: number; ny: number; /** Per square its place in `open`, or −1. */ at: Int32Array; /** Whether the square is fresh water. */ fresh: Uint8Array; open: Float32Array }

const mx = (lon: number) => (lon + 180) / 360;
const my = (lat: number) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2;

/** Where a square of the box falls on the water's own squares. */
export function lakePlace(l: Lakes, lon: number, lat: number): [number, number] {
  return [((mx(lon) - l.merc[0]) / (l.merc[2] - l.merc[0])) * l.water.width, ((my(lat) - l.merc[1]) / (l.merc[3] - l.merc[1])) * l.water.height];
}

/** Measures the open water for the squares of a box, a slice at a time so the map keeps moving. `needs`: whether the wind's waves count at a place. */
export function* measure(l: Lakes, bbox: readonly [number, number, number, number], nx: number, ny: number, needs: (lon: number, lat: number, fresh: boolean) => boolean): Generator<void, Openings> {
  const at = new Int32Array(nx * ny).fill(-1), fresh = new Uint8Array(nx * ny), rows: Float32Array[] = [], raw = new Float32Array(WAYS);
  for (let j = 0; j < ny; j++) {
    const lat = bbox[1] + ((j + 0.5) / ny) * (bbox[3] - bbox[1]);
    for (let i = 0; i < nx; i++) {
      const lon = bbox[0] + ((i + 0.5) / nx) * (bbox[2] - bbox[0]), [x, y] = lakePlace(l, lon, lat);
      if (!wet(l.water, x, y)) continue;
      const k = j * nx + i, f = l.fresh[Math.floor(y) * l.water.width + Math.floor(x)]! >= 128;
      fresh[k] = f ? 1 : 0;
      if (!needs(lon, lat, f)) continue;
      at[k] = rows.length;
      rows.push(openWater(l.water, x, y, new Float32Array(WAYS), raw));
    }
    yield;
  }
  const open = new Float32Array(rows.length * WAYS);
  rows.forEach((r, q) => open.set(r, q * WAYS));
  return { bbox, nx, ny, at, fresh, open };
}

/** Waves of a view, with how much of each square is known (0 to 1). */
export interface WavePicture extends WaveGrid { cover: Float32Array }

/** The square of a picture a place falls in, whichever turn round the world it is given on, or −1. */
export function squareAt({ bbox: [w, s, e, n], nx, ny }: WavePicture, lon: number, lat: number): number {
  const i = Math.floor(((lon - 360 * Math.floor((lon - w) / 360) - w) / (e - w)) * nx), j = Math.floor(((lat - s) / (n - s)) * ny);
  return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i;
}

/**
 * One picture of a box from the models that reach it, best first, and the
 * wind's waves where none does. `winds`: the wind at a place, now and each
 * hour before. `before`: the last picture of the same hour, for the water the
 * wind's waves are not worked out for yet in this box.
 */
export function compose(bbox: readonly [number, number, number, number], nx: number, ny: number, models: readonly Filled[], lakes: { openings: Openings; winds: (lon: number, lat: number) => (Wind | null)[] } | null, before: WavePicture | null = null): WavePicture {
  const size = nx * ny, h = new Float32Array(size).fill(NaN), t = new Float32Array(size), e = new Float32Array(size), n = new Float32Array(size), cover = new Float32Array(size);
  const got: Sample = { h: 0, t: 0, e: 0, n: 0, km: 0 }, under: Sample = { ...got };
  for (let j = 0; j < ny; j++) {
    const lat = bbox[1] + ((j + 0.5) / ny) * (bbox[3] - bbox[1]);
    for (let i = 0; i < nx; i++) {
      const lon = bbox[0] + ((i + 0.5) / nx) * (bbox[2] - bbox[0]), k = j * nx + i, isFresh = !!lakes?.openings.fresh[k] && !greatLakes(lon, lat);
      let share = 0;
      if (!isFresh) {
        // The first model that reaches the place speaks; a stand-in near its edge shares it with the next ones.
        let left = 1, h0 = 0, t0 = 0, e0 = 0, n0 = 0;
        for (const m of models) {
          if (read(m, lon, lat, under)) {
            if (left === 1) share = modelShare(under.km, m.km);
            const mine = left * (m.standIn ? standing(m, lon, lat) : 1);
            h0 += mine * under.h; t0 += mine * under.t; e0 += mine * under.e; n0 += mine * under.n; left -= mine;
            if (left < 0.01) break;
          } else if (left === 1 && m.alone?.some(([w, s, x, y]) => lon > w && lon < x && lat > s && lat < y)) break;
        }
        const sum = 1 - left;
        if (sum > 0) { got.h = h0 / sum; got.t = t0 / sum; got.e = e0 / sum; got.n = n0 / sum; } else share = 0;
      }
      const place = lakes?.openings.at[k] ?? -1, sea = share < 1 && place >= 0 ? madeByWind(lakes!.winds(lon, lat), lakes!.openings.open.subarray(place * WAYS, (place + 1) * WAYS)) : null;
      // A coast the model just misses keeps its waves until the wind's are known.
      if (!sea && share < 1 && before) {
        const q = squareAt(before, lon, lat);
        if (q >= 0 && before.cover[q]) { h[k] = before.h[q]!; t[k] = before.t[q]!; e[k] = before.e[q]!; n[k] = before.n[q]!; cover[k] = 1; continue; }
      }
      if (!sea && !share) continue;
      if (!sea) { h[k] = got.h; t[k] = got.t; e[k] = got.e; n[k] = got.n; cover[k] = 1; continue; }
      const a = (sea.from + 180) * RAD;
      h[k] = Math.sqrt(share * got.h * got.h + (1 - share) * sea.h * sea.h);
      t[k] = share * got.t + (1 - share) * sea.t;
      e[k] = share * got.e + (1 - share) * Math.sin(a);
      n[k] = share * got.n + (1 - share) * Math.cos(a);
      cover[k] = 1;
    }
  }
  // A square whose middle lies on the shore is worked out for no waves: it takes its neighbours', and the map's own shoreline cuts the colours.
  if (lakes) reachShore({ bbox, nx, ny, h, t, e, n, cover });
  return { bbox, nx, ny, h, t, e, n, cover };
}

/** Squares the picture's waves are carried in over the shore. */
const OVER_SHORE = 3;
/** Carries the waves a few squares past their edge, each ring the mean of the known squares beside it. In place. */
function reachShore(p: WavePicture): void {
  const { nx, ny, h, t, e, n, cover } = p, parts = [h, t, e, n];
  for (let r = 0; r < OVER_SHORE; r++) {
    const ring: number[] = [], means: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, sum = [0, 0, 0, 0];
      if (cover[k]) continue;
      let c = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) {
        const q = b * nx + a;
        if (cover[q]) { c++; parts.forEach((v, m) => { sum[m]! += v[q]!; }); }
      }
      if (c) { ring.push(k); means.push(...sum.map((v) => v / c)); }
    }
    ring.forEach((k, q) => { parts.forEach((v, m) => { v[k] = means[q * 4 + m]!; }); cover[k] = 1; });
  }
}
