// The snow over a stretch of country (the Snow layer's map, zoomed in): the
// same hourly sum as at the pin (core/snow/budget.ts) for every square of a
// grid. The weather comes from a few places around it: at each, what every
// hour does to snow is worked out at a ladder of heights, and each square
// blends its four nearest places at its own height. Runs in a worker
// (app/snow/snow-worker.ts).
import type { PointSeries } from '../vocabulary';
import { bandsAt } from '../elevation/bands';
import { runSnow, snowDay, TERMS, type Run } from './budget';
import { lastAt } from './place';
import { stepHours, sunLean, termsAt, type Sunshine } from './terms';

export interface SnowMapJob {
  /** Places with weather, row by row from the south: series[j * lons.length + i]. One place alone gives the same weather everywhere. */
  lats: number[];
  lons: number[];
  series: PointSeries[];
  sky: (Sunshine | undefined)[];
  /** The model's own ground at each place (m). */
  ground: number[];
  /** The squares, rows south to north: height (m), slope, and the depth (m) known at `at`. */
  bbox: readonly [number, number, number, number];
  nx: number;
  ny: number;
  heights: Float32Array;
  east: Float32Array;
  north: Float32Array;
  known: Float32Array;
  at: Date;
}

export interface SnowMap {
  times: Date[];
  bbox: readonly [number, number, number, number];
  nx: number;
  ny: number;
  heights: Float32Array;
  /** Depth in millimetres after each time, square by square: depth[square * times.length + time]. NO_SNOW_KNOWN: none known. */
  depth: Uint16Array;
}
export const NO_SNOW_KNOWN = 65535;
/** Heights the weather is worked out at: this far apart (m), and never more than this many. */
const RUNG = 150, MOST_RUNGS = 18;

const cell = (axis: readonly number[], v: number): [number, number] => {
  if (axis.length < 2) return [0, 0];
  let i = 0;
  while (i < axis.length - 2 && axis[i + 1]! <= v) i++;
  return [i, Math.max(0, Math.min(1, (v - axis[i]!) / (axis[i + 1]! - axis[i]!)))];
};

export function snowMap(job: SnowMapJob): SnowMap {
  const { lats, lons, nx, ny, heights, bbox } = job;
  // The hours every place has.
  const first = job.series[0]!;
  const n = first.times.length, count = nx * ny;
  let low = Infinity, high = -Infinity;
  for (let k = 0; k < count; k++) { const z = heights[k]!; if (z < low) low = z; if (z > high) high = z; }
  const rungs = Math.max(2, Math.min(MOST_RUNGS, Math.ceil((high - low) / RUNG) + 1));
  const stepUp = Math.max(1, (high - low) / (rungs - 1));
  const ladder = Array.from({ length: rungs }, (_, k) => low + k * stepUp);
  const tables = job.series.map((s, p) => termsAt(s, ladder, { ground: job.ground[p]!, bands: bandsAt(s.lat, s.lon) }, job.sky[p]));
  const midLat = (bbox[1] + bbox[3]) / 2, midLon = (bbox[0] + bbox[2]) / 2;
  const hours = stepHours(first), lean = sunLean(first.times, midLat, midLon);
  const at = lastAt(first.times, job.at.getTime()), day = snowDay(job.at, midLat);
  const terms = new Float32Array(n * TERMS), run: Run = { depth: new Float32Array(n) };
  const depth = new Uint16Array(count * n).fill(NO_SNOW_KNOWN);
  for (let j = 0; j < ny; j++) {
    const [jl, wj] = cell(lats, bbox[1] + ((j + 0.5) / ny) * (bbox[3] - bbox[1]));
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i, known = job.known[k]!;
      if (!Number.isFinite(known)) continue;
      const [il, wi] = cell(lons, bbox[0] + ((i + 0.5) / nx) * (bbox[2] - bbox[0]));
      const up = (heights[k]! - low) / stepUp, r = Math.min(rungs - 2, Math.floor(up)), wr = up - r;
      terms.fill(0);
      for (const [dj, di, w] of [[0, 0, (1 - wj) * (1 - wi)], [0, 1, (1 - wj) * wi], [1, 0, wj * (1 - wi)], [1, 1, wj * wi]] as const) {
        if (w <= 0) continue;
        const t = tables[(jl + dj) * lons.length + il + di]!, a = t[r]!, b = t[r + 1]!, wa = w * (1 - wr), wb = w * wr;
        for (let q = 0; q < terms.length; q++) terms[q] = terms[q]! + a[q]! * wa + b[q]! * wb;
      }
      runSnow({ terms, hours, ...lean }, { east: job.east[k]!, north: job.north[k]! }, known, at, day, run);
      const o = k * n;
      for (let q = 0; q < n; q++) depth[o + q] = Math.min(65534, Math.round(run.depth[q]! * 1000));
    }
  }
  return { times: first.times, bbox, nx, ny, heights, depth };
}

/** Depth and change (cm) over the squares, from one time to another: the change over the hours held; NaN where none is known. */
export function mapSlice(m: SnowMap, t: number, from: number, to: number): { depth: Float32Array; change: Float32Array } {
  const n = m.times.length, count = m.nx * m.ny;
  const i = lastAt(m.times, t), a = Math.max(0, lastAt(m.times, from)), b = lastAt(m.times, to);
  const depth = new Float32Array(count).fill(NaN), change = new Float32Array(count).fill(NaN);
  for (let k = 0; k < count; k++) {
    const o = k * n;
    if (m.depth[o] === NO_SNOW_KNOWN) continue;
    if (i >= 0) depth[k] = m.depth[o + i]! / 10;
    if (b > a) change[k] = (m.depth[o + b]! - m.depth[o + a]!) / 10;
  }
  return { depth, change };
}
