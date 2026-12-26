// The sea's height over a box of the map: the forecast's own sea (one value
// every 15 km), brought to the tide stations' predictions where there are any,
// so the map and the card agree; stations alone where there is no forecast (a
// time before it, or no signal). Rivers, lakes and inlets with a tide of their
// own take it. Metres from each place's own middle level.
import { basinAt, onRiver, SECHELT_STATION } from './places';
import { kmBetween, stationTide, type TideStation, type TideStations } from './stations';

export interface Grid { bbox: readonly [number, number, number, number]; nx: number; ny: number; values: Float32Array }

/** The stations a square listens to, at most. */
const NEAREST = 5;
/** A station's word counts for less with distance: as much as the forecast at this many km. */
const REACH_KM = 45;
/** Without a forecast, colours end between these distances from the nearest station (km). */
const FULL_KM = 60, NONE_KM = 120;
/** A station this much (m) off the forecast sea stands in a lagoon or a river mouth: it speaks for itself only. */
const ODD_M = 0.8;

/** Empty squares filled from the sea beside them, `rounds` squares deep: coasts and inlets the forecast's squares miss. */
export function spread(f: Grid, rounds: number): Grid {
  let v = Float32Array.from(f.values);
  for (let r = 0; r < rounds; r++) {
    const next = Float32Array.from(v);
    let left = 0;
    for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
      const k = j * f.nx + i;
      if (Number.isFinite(v[k]!)) continue;
      let sum = 0, n = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(f.ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(f.nx - 1, i + 1); a++) { const q = v[b * f.nx + a]!; if (Number.isFinite(q)) { sum += q; n++; } }
      if (n) next[k] = sum / n; else left++;
    }
    v = next;
    if (!left) break;
  }
  return { ...f, values: v };
}

/** A grid's value at a place, blended between squares; not a number outside. */
export function sampleGrid(f: Grid, lon: number, lat: number): number {
  const x = ((lon - f.bbox[0]) / (f.bbox[2] - f.bbox[0])) * f.nx - 0.5, y = ((lat - f.bbox[1]) / (f.bbox[3] - f.bbox[1])) * f.ny - 0.5;
  if (x < -1 || y < -1 || x > f.nx || y > f.ny) return NaN;
  const i = Math.floor(x), j = Math.floor(y);
  let sum = 0, weight = 0;
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const v = f.values[Math.min(f.ny - 1, Math.max(0, j + b)) * f.nx + Math.min(f.nx - 1, Math.max(0, i + a))]!, w = (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j);
    if (w > 0 && Number.isFinite(v)) { sum += w * v; weight += w; }
  }
  return weight ? sum / weight : NaN;
}

/** What every square of a box listens to, worked out once and used for every hour. */
export interface Plan {
  bbox: readonly [number, number, number, number]; nx: number; ny: number;
  stations: TideStation[];
  /** Per square: up to NEAREST stations (index, −1 for none), their weights, and the nearest one's distance (km). */
  who: Int16Array; weight: Float32Array; km: Float32Array;
  /** Squares on a river or in a basin with its own level. */
  own: Map<number, Record<string, number>>;
}

export function planMap(all: TideStations, bbox: readonly [number, number, number, number], nx: number, ny: number): Plan {
  const [w, s, e, n] = bbox, midLat = (s + n) / 2, kx = 111.32 * Math.max(0.05, Math.cos((midLat * Math.PI) / 180)), pad = NONE_KM / 111;
  const turn = (lon: number) => { const m = (w + e) / 2; return lon + 360 * Math.round((m - lon) / 360); };
  const stations = all.list.filter((x) => x.name !== SECHELT_STATION && x.lat > s - pad && x.lat < n + pad && Math.abs(turn(x.lon) - (w + e) / 2) < (e - w) / 2 + (pad * 111) / kx);
  const xs = stations.map((x) => turn(x.lon) * kx), ys = stations.map((x) => x.lat * 111.32);
  const who = new Int16Array(nx * ny * NEAREST).fill(-1), weight = new Float32Array(nx * ny * NEAREST), km = new Float32Array(nx * ny).fill(Infinity), own = new Map<number, Record<string, number>>();
  const d2 = new Float64Array(NEAREST);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, lon = w + ((i + 0.5) / nx) * (e - w), lat = s + ((j + 0.5) / ny) * (n - s);
    const basin = basinAt(lon, lat), river = basin ? null : onRiver(lon, lat);
    if (basin === 'Harrison Lake') own.set(k, {});
    else if (basin) own.set(k, { [basin]: 1 });
    else if (river) own.set(k, river);
    d2.fill(Infinity);
    const x = lon * kx, y = lat * 111.32, o = k * NEAREST;
    for (let q = 0; q < stations.length; q++) {
      const d = (xs[q]! - x) ** 2 + (ys[q]! - y) ** 2;
      if (d >= d2[NEAREST - 1]! || d > NONE_KM * NONE_KM) continue;
      let p = NEAREST - 1;
      while (p > 0 && d2[p - 1]! > d) { d2[p] = d2[p - 1]!; who[o + p] = who[o + p - 1]!; p--; }
      d2[p] = d; who[o + p] = q;
    }
    for (let p = 0; p < NEAREST; p++) if (who[o + p]! >= 0) weight[o + p] = 1 / (d2[p]! + 1);
    km[k] = Math.sqrt(d2[0]!);
  }
  return { bbox, nx, ny, stations, who, weight, km, own };
}

/**
 * The height over a plan's box at one time. `sea`: the forecast's sea, tide
 * and weather; `surge`: the weather's part of it; both already spread to the
 * coast, or null. `level`: the level of a river gauge, Pitt Lake or Sechelt
 * Inlet from its own middle, not a number while it is not known.
 */
export function heightsAt(all: TideStations, plan: Plan, t: number, sea: Grid | null, surge: Grid | null, level: (of: string) => number): Grid & { cover: Float32Array } {
  const { bbox, nx, ny } = plan, [w, s, e, n] = bbox, values = new Float32Array(nx * ny).fill(NaN), cover = new Float32Array(nx * ny);
  const word = plan.stations.map((x) => {
    let lon = x.lon;
    while (lon < w - 180) lon += 360;
    while (lon > e + 180) lon -= 360;
    const added = surge ? sampleGrid(surge, lon, x.lat) : NaN, here = stationTide(all, x, t) + (Number.isFinite(added) ? added : 0);
    if (!sea) return here;
    const off = here - sampleGrid(sea, lon, x.lat);
    return Math.abs(off) < ODD_M ? off : NaN;
  });
  const know = new Map<string, number>(), ask = (of: string) => { let v = know.get(of); if (v === undefined) { v = level(of); know.set(of, v); } return v; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, o = k * NEAREST;
    let sum = 0, weight = 0;
    for (let p = 0; p < NEAREST; p++) { const q = plan.who[o + p]!; if (q < 0) break; const v = word[q]!; if (Number.isFinite(v)) { sum += v * plan.weight[o + p]!; weight += plan.weight[o + p]!; } }
    let v = NaN, c = 0;
    if (sea) {
      v = sampleGrid(sea, w + ((i + 0.5) / nx) * (e - w), s + ((j + 0.5) / ny) * (n - s)) + sum / (weight + 1 / REACH_KM ** 2);
      c = Number.isFinite(v) ? 1 : 0;
    }
    if (!c && weight) { v = sea ? NaN : sum / weight; c = Number.isFinite(v) ? Math.min(1, Math.max(0, (NONE_KM - plan.km[k]!) / (NONE_KM - FULL_KM))) : 0; }
    const own = plan.own.get(k);
    if (own) {
      let level = 0, known = Object.keys(own).length > 0;
      for (const [of, share] of Object.entries(own)) { const x = of === 'sea' ? v : ask(of); if (Number.isFinite(x)) level += share * x; else if (share > 0) known = false; }
      v = known ? level : NaN; c = known ? 1 : 0;
    }
    if (c > 0) { values[k] = v; cover[k] = c; }
  }
  return { bbox, nx, ny, values, cover };
}

/** The stations named on the map: spread out, the ones nearest the middle first. `room` says whether a mark fits at a place. */
export function pickMarks(stations: readonly TideStation[], middle: { lat: number; lon: number }, room: (s: TideStation) => boolean): TideStation[] {
  return [...stations].sort((a, b) => kmBetween(middle.lat, middle.lon, a.lat, a.lon) - kmBetween(middle.lat, middle.lon, b.lat, b.lon)).filter(room);
}
