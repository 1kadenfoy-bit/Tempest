// "Along the route" charts (Kaden, Dec 15 2026, Round 9): every weather layer
// shows its value against distance along the route in use, in bars of a fixed
// length of route, each bar the low to high of the points in it. Pure: each
// layer gives the value at a point; this groups them.
import type { RouteInUse, RoutePoint } from './weather';

/** Each bar covers this much of the route (metres). */
export const ALONG_BIN_M = 500;

/** The points of the route in each stretch of `binM`, in order (empty stretches left out). */
export function stretches(r: RouteInUse, binM = ALONG_BIN_M): { from: number; to: number; points: RoutePoint[] }[] {
  const total = r.points.at(-1)?.d ?? 0;
  const n = Math.max(1, Math.ceil(total / binM));
  const out: { from: number; to: number; points: RoutePoint[] }[] = [];
  for (let k = 0; k < n; k++) {
    const from = k * binM, to = Math.min(total, (k + 1) * binM);
    const points = r.points.filter((p) => p.d >= from && (p.d < to || (k === n - 1 && p.d <= to)));
    if (points.length) out.push({ from, to, points });
  }
  return out;
}

/** Low, high and average of the finite numbers (NaN when none). */
export function spread(values: readonly number[]): { lo: number; hi: number; avg: number } {
  const v = values.filter(Number.isFinite);
  if (!v.length) return { lo: NaN, hi: NaN, avg: NaN };
  return { lo: Math.min(...v), hi: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length };
}
