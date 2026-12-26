// Numbers at even times, read between them; and the turns of the tide.

export interface Series { from: number; step: number; values: ArrayLike<number> }

/** The value at a time (ms), blended between its steps; NaN outside. */
export function at(s: Series | null | undefined, t: number): number {
  if (!s) return NaN;
  const x = (t - s.from) / s.step, i = Math.floor(x), n = s.values.length;
  if (x === n - 1) return s.values[n - 1]!;
  if (!(i >= 0) || i >= n - 1) return NaN;
  return s.values[i]! + (s.values[i + 1]! - s.values[i]!) * (x - i);
}

/** Values known at uneven times, put on even ones; gaps longer than `gap` stay empty. */
export function evenly(points: readonly { t: number; v: number }[], from: number, step: number, count: number, gap = 3 * 3_600_000): Series {
  const values = new Float64Array(count).fill(NaN);
  let k = 0;
  for (let i = 0; i < count; i++) {
    const t = from + i * step;
    while (k < points.length - 2 && points[k + 1]!.t < t) k++;
    const a = points[k], b = points[k + 1];
    if (a?.t === t) values[i] = a.v;
    else if (b?.t === t) values[i] = b.v;
    else if (a && b && a.t <= t && t <= b.t && b.t - a.t <= gap) values[i] = a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  }
  return { from, step, values };
}

export interface Turn { t: number; high: boolean; level: number }
const STEP = 600_000;
/** Turns this close in height (m) are ripples of one, not two. */
const RIPPLE = 0.03;

/** The highs and lows between two times (ms), oldest first, from a level that can be asked at any time. */
export function turnsOf(level: (t: number) => number, from: number, to: number): Turn[] {
  const out: Turn[] = [], start = Math.ceil(from / STEP) * STEP;
  let a = level(start - STEP), b = level(start);
  for (let t = start; t <= to; t += STEP) {
    const c = level(t + STEP), high = b > a && b >= c, low = b < a && b <= c;
    if (high || low) {
      // The top of the curve through the three readings.
      const bend = a - 2 * b + c, off = bend ? (0.5 * (a - c)) / bend : 0;
      out.push({ t: t + off * STEP, high, level: b - 0.25 * (a - c) * off });
    }
    a = b; b = c;
  }
  // A ripple on the way up or down is a pair of turns with almost nothing between them.
  for (let k = 1; k < out.length;) {
    if (Math.abs(out[k]!.level - out[k - 1]!.level) < RIPPLE) { out.splice(k - 1, 2); k = Math.max(1, k - 1); } else k++;
  }
  return out;
}

/** The values at closer times, `times` as many, along a smooth curve through them: an hourly tide keeps the height and the moment of its turns. */
export function finer(s: Series, times: number): Series {
  const n = s.values.length, values = new Float64Array((n - 1) * times + 1), v = s.values;
  for (let k = 0; k < values.length; k++) {
    const i = Math.min(n - 2, Math.floor(k / times)), x = k / times - i, b = v[i]!, c = v[i + 1]!, a = i ? v[i - 1]! : NaN, d = i < n - 2 ? v[i + 2]! : NaN;
    const from = Number.isFinite(a) ? (c - a) / 2 : c - b, to = Number.isFinite(d) ? (d - b) / 2 : c - b;
    values[k] = x === 0 ? b : b + x * (from + x * (3 * (c - b) - 2 * from - to + x * (2 * (b - c) + from + to)));
  }
  return { from: s.from, step: s.step / times, values };
}

/** Two series as one: `first` where it has a value, else `then`. Both on the same even times. */
export function joined(first: Series, then: Series | null): Series {
  if (!then) return first;
  const step = first.step, from = Math.min(first.from, then.from), end = Math.max(first.from + (first.values.length - 1) * step, then.from + (then.values.length - 1) * step);
  const values = Array.from({ length: Math.round((end - from) / step) + 1 }, (_, k) => {
    const t = from + k * step, a = first.values[Math.round((t - first.from) / step)];
    return a !== undefined && Number.isFinite(a) ? a : then.values[Math.round((t - then.from) / step)] ?? NaN;
  });
  return { from, step, values };
}
