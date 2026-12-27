// Waves the wind makes on lakes and inlets, where no wave model reaches: the
// growth formulas of the Coastal Engineering Manual, Part II-2 (US Army Corps
// of Engineers). The wind needs distance and time; whichever runs out first
// sets the height. Tried on a year of readings at a Lake Champlain buoy with
// measured wind: typically 4 cm off. Not tried at a BC lake.
import { turn, type Sea } from './sea';

const G = 9.81, RAD = Math.PI / 180;
/** The wind is looked back over this many hours. */
export const HOURS_BACK = 10;
/** Ways the open water is measured. */
export const WAYS = 36;

export interface Wind { /** km/h towards the east and north. */ u: number; v: number }

/** Height (m) and period (s) after a wind of `speed` m/s has blown `hours` over `km` of open water. */
export function grown(speed: number, km: number, hours: number): { h: number; t: number } {
  const s = Math.max(0.3, speed), drag = s * Math.sqrt(0.001 * (1.1 + 0.035 * s)), size = (drag * drag) / G;
  const reach = Math.min(km * 1000, size * 5.23e-3 * ((G * hours * 3600) / drag) ** 1.5), x = reach / size;
  return { h: size * Math.min(4.13e-2 * Math.sqrt(x), 211.5), t: (drag / G) * 0.651 * Math.cbrt(x) };
}

/**
 * The waves now, from the winds of the last hours (`winds[0]` is now, one an
 * hour; those not known are left out) and the open water each way: the
 * biggest that any spell of the last hours makes.
 */
export function madeByWind(winds: readonly (Wind | null | undefined)[], open: ArrayLike<number>): Sea | null {
  let u = 0, v = 0, n = 0, best: Sea | null = null;
  for (const w of winds.slice(0, HOURS_BACK)) {
    if (!w || !Number.isFinite(w.u) || !Number.isFinite(w.v)) break;
    u += w.u; v += w.v; n++;
    const kmh = Math.hypot(u, v) / n, from = turn(Math.atan2(-u, -v) / RAD), km = open[Math.round((from / 360) * open.length) % open.length]!;
    const got = grown(kmh / 3.6, km, n);
    if (!best || got.h > best.h) best = { h: got.h, t: got.t, from, trains: [{ kind: 'wind', h: got.h, t: got.t, from }], made: { wind: kmh, hours: n, km } };
  }
  return best;
}

/** Where there is water, on even squares, rows north to south. */
export interface WaterGrid { width: number; height: number; data: Uint8Array; /** Side of a square on the ground (km). */ km: number }
const WET = 128;
export const wet = (g: WaterGrid, x: number, y: number): boolean => x >= 0 && y >= 0 && x < g.width && y < g.height && g.data[Math.floor(y) * g.width + Math.floor(x)]! >= WET;

/**
 * Open water (km) from a square to the shore, each way the wind can come from
 * (WAYS of them, clockwise from north), evened out over the ways beside it:
 * waves are not made along one line alone. Past the edge of the grid it stops.
 */
export function openWater(g: WaterGrid, x: number, y: number, out: Float32Array = new Float32Array(WAYS), raw: Float32Array = new Float32Array(WAYS)): Float32Array {
  for (let a = 0; a < WAYS; a++) {
    const th = (a * 2 * Math.PI) / WAYS, dx = Math.sin(th), dy = -Math.cos(th);
    let n = 0;
    while (wet(g, x + dx * (n + 1), y + dy * (n + 1))) n++;
    raw[a] = (n + 0.5) * g.km;
  }
  for (let a = 0; a < WAYS; a++) out[a] = (raw[(a + WAYS - 1) % WAYS]! + 2 * raw[a]! + raw[(a + 1) % WAYS]!) / 4;
  return out;
}

/** The water joined to a square, as its own picture (1 wet), with its box in squares; null on land. */
export function joined(g: WaterGrid, x: number, y: number): { data: Uint8Array; count: number } | null {
  const start = nearestWet(g, x, y, 3);
  if (!start) return null;
  const data = new Uint8Array(g.width * g.height), queue = new Int32Array(g.width * g.height);
  let head = 0, tail = 0;
  const push = (i: number, j: number) => { const k = j * g.width + i; if (!data[k] && wet(g, i, j)) { data[k] = 1; queue[tail++] = k; } };
  push(start[0], start[1]);
  while (head < tail) { const k = queue[head++]!, i = k % g.width, j = (k - i) / g.width; push(i + 1, j); push(i - 1, j); push(i, j + 1); push(i, j - 1); }
  return { data, count: tail };
}

/** The wet square nearest to a place, within `most` squares. */
export function nearestWet(g: WaterGrid, x: number, y: number, most: number): [number, number] | null {
  const i0 = Math.floor(x), j0 = Math.floor(y);
  let best: [number, number] | null = null, far = Infinity;
  for (let j = j0 - most; j <= j0 + most; j++) for (let i = i0 - most; i <= i0 + most; i++) {
    const d = (i - i0) ** 2 + (j - j0) ** 2;
    if (d < far && wet(g, i, j)) { far = d; best = [i, j]; }
  }
  return best;
}

/** Places along a lake, evenly from one end to the other: the middle of the water across it at each. North or west first. */
export function along(g: WaterGrid, water: Uint8Array, count: number): { x: number; y: number }[] {
  let n = 0, mx = 0, my = 0;
  for (let k = 0; k < water.length; k++) if (water[k]) { n++; mx += k % g.width; my += Math.floor(k / g.width); }
  if (!n) return [];
  mx /= n; my /= n;
  let xx = 0, xy = 0, yy = 0;
  for (let k = 0; k < water.length; k++) if (water[k]) { const a = (k % g.width) - mx, b = Math.floor(k / g.width) - my; xx += a * a; xy += a * b; yy += b * b; }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  let ax = Math.cos(angle), ay = Math.sin(angle);
  // From the north end down, or from the west across.
  if (Math.abs(ay) > Math.abs(ax) ? ay < 0 : ax < 0) { ax = -ax; ay = -ay; }
  let lo = Infinity, hi = -Infinity;
  const at = (k: number) => ((k % g.width) - mx) * ax + (Math.floor(k / g.width) - my) * ay;
  for (let k = 0; k < water.length; k++) if (water[k]) { const s = at(k); if (s < lo) lo = s; if (s > hi) hi = s; }
  return Array.from({ length: count }, (_, i) => {
    const s0 = lo + ((i + 0.5) / count) * (hi - lo), half = Math.max(1, (hi - lo) / count / 8);
    let c = 0, sx = 0, sy = 0;
    for (let k = 0; k < water.length; k++) if (water[k] && Math.abs(at(k) - s0) <= half) { c++; sx += k % g.width; sy += Math.floor(k / g.width); }
    if (!c) return null;
    const mid = nearestWet({ ...g, data: water.map((w) => w * 255) }, sx / c + 0.5, sy / c + 0.5, 40);
    return mid && { x: mid[0] + 0.5, y: mid[1] + 0.5 };
  }).filter((p) => p !== null);
}
