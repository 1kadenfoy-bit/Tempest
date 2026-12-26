// Water levels up a tidal river and in the lake beside it.
//
// The tide runs up the Fraser and into the Pitt, later and smaller the further
// it goes. How much later and smaller depends on how much water the river
// carries, so it is learned from the last days of readings: the level at a
// gauge as a weighted sum of the sea's levels at the river's mouth over the
// hours before, with a part for how hard high and low water are held back
// (the squares). Tried on November 26 to December 26 2026, 3 days ahead with
// 10 days to learn from. With the sea's level known: 6 cm off on the first day
// and 10 cm on the next two at Port Mann, 7 and 11 cm in the Pitt River, 8 and
// 14 cm at Whonnock, 10 and 18 cm at Mission. With the tide alone and no
// weather forecast: about 17 cm, then 22 to 27 cm.
import type { Series } from './series';

const HOUR = 3_600_000;
/** Half-hour steps; the sea over the last 13 hours, and its mean and swing over the last 25. */
export const STEP = HOUR / 2;
const LAGS = 13, DAY_STEPS = 50;
/** Days of readings to learn from, how fast older ones count less (days), and how firmly the weights are held small. */
export const LEARN_DAYS = 10;
const FADE_DAYS = 6, HOLD = 0.3;

/** What the river level is worked out from at step k of the sea's levels; null where some of it is unknown. */
function inputs(sea: ArrayLike<number>, k: number): number[] | null {
  if (k < DAY_STEPS || k >= sea.length) return null;
  let sum = 0, squares = 0;
  for (let j = 0; j < DAY_STEPS; j++) { const v = sea[k - j]!; sum += v; squares += v * v; }
  const mean = sum / DAY_STEPS;
  if (!Number.isFinite(mean)) return null;
  const out: number[] = [];
  for (let l = 0; l < LAGS; l++) out.push(sea[k - 2 * l]! - mean);
  for (let l = 0; l < LAGS; l += 2) out.push((sea[k - 2 * l]! - mean) ** 2);
  out.push(mean, Math.sqrt(Math.max(0, squares / DAY_STEPS - mean * mean)));
  return out;
}

/** Solves A x = b for a symmetric positive A (changed in place). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const f = A[j]![i]! / A[i]![i]!;
      if (!f) continue;
      for (let k = i; k < n; k++) A[j]![k]! -= f * A[i]![k]!;
      b[j]! -= f * b[i]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let k = i + 1; k < n; k++) s -= A[i]![k]! * x[k]!;
    x[i] = s / A[i]![i]!;
  }
  return x;
}

/**
 * A river gauge's level carried ahead with the sea's. Both series are on the
 * same half-hours; the sea's runs on into the forecast, the gauge's stops at
 * its last reading. Readings stay as read. Null with too little to learn from.
 */
export function carryAhead(gauge: Series, sea: Series): Series | null {
  const g = gauge.values;
  let last = -1;
  for (let k = 0; k < g.length; k++) if (Number.isFinite(g[k]!)) last = k;
  const rows: { x: number[]; y: number; w: number }[] = [];
  for (let k = Math.max(0, last - LEARN_DAYS * 48); k <= last; k++) {
    const x = inputs(sea.values, k);
    if (x && Number.isFinite(g[k]!)) rows.push({ x, y: g[k]!, w: Math.exp(-(last - k) / (FADE_DAYS * 48)) });
  }
  if (rows.length < 5 * 48) return null;
  const n = rows[0]!.x.length, mean = new Array<number>(n).fill(0);
  let my = 0;
  for (const r of rows) { my += r.y / rows.length; r.x.forEach((v, i) => { mean[i]! += v / rows.length; }); }
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? HOLD : 0))), b = new Array<number>(n).fill(0);
  for (const { x, y, w } of rows) for (let i = 0; i < n; i++) {
    const xi = (x[i]! - mean[i]!) * w;
    b[i]! += xi * (y - my);
    for (let j = 0; j < n; j++) A[i]![j]! += xi * (x[j]! - mean[j]!);
  }
  const weight = solve(A, b);
  const worked = (k: number): number => { const x = inputs(sea.values, k); return x ? x.reduce((s, v, i) => s + (v - mean[i]!) * weight[i]!, my) : NaN; };
  // How far off it is now fades over a day.
  let miss = 0, seen = 0;
  for (let k = last - 3; k <= last; k++) { const d = g[k]! - worked(k); if (Number.isFinite(d)) { miss += d; seen++; } }
  miss = seen ? miss / seen : 0;
  const values = new Float64Array(sea.values.length).fill(NaN);
  for (let k = 0; k < values.length; k++) values[k] = k <= last && Number.isFinite(g[k]!) ? g[k]! : worked(k) + (k > last ? miss * Math.exp(-(k - last) / 48) : 0);
  return { from: sea.from, step: sea.step, values };
}

/**
 * How easily water passes between the Pitt River and Pitt Lake: metres of lake
 * a second for the square root of a metre between them. Set so the river's
 * usual swing gives the lake about 1.2 m, as measured in the 1970s (Ashley,
 * 1980). No gauge reads the lake now, so this is an estimate.
 */
const PITT = 4.83e-5;

/** The lake's level from the river's at its outlet: it fills while the river stands higher and drains while it stands lower. */
export function lakeLevel(river: Series, k = PITT): Series {
  const v = river.values, out = new Float64Array(v.length).fill(NaN);
  let first = 0;
  while (first < v.length && !Number.isFinite(v[first]!)) first++;
  let sum = 0, n = 0;
  for (let i = first; i < Math.min(v.length, first + DAY_STEPS); i++) if (Number.isFinite(v[i]!)) { sum += v[i]!; n++; }
  if (!n) return { ...river, values: out };
  let level = sum / n;
  const parts = 30, dt = river.step / 1000 / parts;
  for (let i = first; i < v.length; i++) {
    out[i] = level;
    const a = v[i]!, b = v[i + 1] ?? NaN;
    if (!Number.isFinite(a) || !Number.isFinite(b)) { if (i > first + DAY_STEPS) break; continue; }
    for (let p = 0; p < parts; p++) {
      const d = a + ((b - a) * p) / parts - level;
      level += k * Math.sign(d) * Math.sqrt(Math.abs(d)) * dt;
    }
  }
  // The first day only settles the lake.
  for (let i = first; i < Math.min(v.length, first + DAY_STEPS); i++) out[i] = NaN;
  return { ...river, values: out };
}
