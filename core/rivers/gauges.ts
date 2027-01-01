// A river gauge: its record, what it measured and what is forecast for it,
// joined into one line of hours. Pure sums, no UI and no provider.

export const HOUR = 3_600_000;

/** One gauge as the app's own files hold it (tools/rivers/build.mjs, usa.mjs). */
export interface RiverGauge {
  id: string;
  name: string;
  /** Where on the river ("near Brackendale"). */
  spot: string;
  /** The province, territory or US state it stands in, two letters: none is shared by both countries. */
  prov?: string;
  lat: number;
  lon: number;
  /** The land that drains to it (km²). */
  area?: number;
  /** The flow its land would usually yield (m³/s), by the same reckoning as the rivers' lines, for those on the BC survey. */
  mean?: number;
  /** The BC River Forecast Centre, or the US Weather Service, forecasts it. */
  fc?: number;
  /** The Weather Service's own letters for it, in the US. */
  lid?: string;
  /** Flows (m³/s) that 0, 2, 10, 25, 50, 75, 90, 97, 99, 99.8 and 100% of its days stayed under. */
  pct?: number[];
  /** Each month's flow on a low, a middle and a high day (1 in 10, 5 in 10, 9 in 10). */
  mon?: (number[] | null)[];
  /** Each month's average flow over all years on record, and how many years that is. */
  avg?: (number[] | null)[];
  /** The first year of those averages. */
  since?: number;
  years?: number;
  last?: string;
  /** Level from flow: ln a, b, h0 (m), typical miss (cm). */
  rate?: number[];
  /** Places that stand for the land draining to it: latitude, longitude, share of 100. */
  basin?: number[][];
}
const PROVINCES = new Set(['BC', 'AB', 'SK', 'MB', 'ON', 'QC', 'NB', 'NS', 'PE', 'NL', 'YT', 'NT', 'NU']);
/** Whether a gauge's two letters are a US state's. */
export const isState = (prov: string | undefined): boolean => prov !== undefined && !PROVINCES.has(prov);

/** Readings on whole hours since 1970: level (m, the gauge's own zero) and flow (m³/s). */
export interface Readings { from: number; level: (number | null)[]; flow: (number | null)[] }
/** A gauge's average flow each day (m³/s), from a day counted since 1970. */
export interface DailyFlow { from: number; flow: (number | null)[] }
/** A forecast of the flow, every `step` hours, with its lower and upper bound. */
export interface FlowForecast { issued: number; from: number; step: number; q: number[]; lo: number[]; hi: number[] }

/** A gauge's hours in one line: measured first, then forecast. NaN where neither says. */
export interface GaugeLine {
  from: number;
  /** The hour of the last reading; NaN with none. */
  read: number;
  /** The last hour with a flow. */
  end: number;
  issued: number | null;
  flow: Float32Array;
  lo: Float32Array;
  hi: Float32Array;
  level: Float32Array;
}

const WORDS: readonly [below: number, word: string][] = [[2, 'Very low'], [3, 'Low'], [5, 'Usual'], [6, 'High'], [8, 'Very high'], [Infinity, 'Near record']];
export const placeWord = (place: number): string => WORDS.find(([m]) => place < m)![1];

/** Where a flow stands in the river's own record: 0 its lowest day, 10 its highest. */
export function placeOf(pct: readonly number[], q: number): number {
  if (!(q > pct[0]!)) return 0;
  for (let i = 1; i < pct.length; i++) if (q < pct[i]!) return i - 1 + (q - pct[i - 1]!) / Math.max(1e-6, pct[i]! - pct[i - 1]!);
  return pct.length - 1;
}

export const levelFromFlow = (rate: readonly number[], q: number): number => rate[2]! + Math.exp((Math.log(q) - rate[0]!) / rate[1]!);

/** How long the gap between forecast and river at the last reading is carried ahead (hours, to 1/e). */
const CARRY = 240;
/** The gap is trusted up to this factor. */
const MOST = 4;
/** Readings this far apart (hours) are still one line. */
const GAP = 3;
/** Readings come up to two hours late: the last one stands for now this long (hours) where no forecast goes on from it. */
const HELD = 6;

function filled(values: readonly (number | null)[]): Float32Array {
  const out = Float32Array.from(values, (v) => v ?? NaN);
  for (let i = 1, last = Number.isFinite(out[0]) ? 0 : -1; i < out.length; i++) {
    if (!Number.isFinite(out[i])) continue;
    if (last >= 0 && i - last > 1 && i - last <= GAP) for (let k = last + 1; k < i; k++) out[k] = out[last]! + ((out[i]! - out[last]!) * (k - last)) / (i - last);
    last = i;
  }
  return out;
}
const between = (v: readonly number[], from: number, step: number, hour: number): number => {
  const x = (hour - from) / step, i = Math.floor(x);
  if (x === v.length - 1) return v.at(-1)!;
  return i >= 0 && i < v.length - 1 ? v[i]! + (v[i + 1]! - v[i]!) * (x - i) : NaN;
};

/**
 * One line of hours from `from` on: what was measured, then the forecast set to
 * meet the last reading (the whole forecast is raised or lowered by what it was
 * off there, less so days ahead). The level ahead comes from the flow, set to
 * meet the last level the same way.
 */
export function joinLine(g: RiverGauge, from: number, past: Readings | null, forecast: FlowForecast | null): GaugeLine {
  const cut = (v: (number | null)[] | undefined) => filled(Array.from({ length: Math.max(0, past ? past.from + past.flow.length - from : 0) }, (_, i) => v?.[from + i - past!.from] ?? null));
  const q = cut(past?.flow), h = cut(past?.level);
  const lastOf = (v: Float32Array) => { for (let i = v.length - 1; i >= 0; i--) if (Number.isFinite(v[i])) return i; return -1; };
  const lq = lastOf(q), lh = lastOf(h), read = Math.max(lq, lh), until = forecast ? forecast.from + (forecast.q.length - 1) * forecast.step - from + 1 : 0, n = Math.max(q.length + 1, until);
  const line: GaugeLine = { from, read: read >= 0 ? from + read : NaN, end: lq >= 0 ? from + lq : NaN, issued: null, flow: new Float32Array(n).fill(NaN), lo: new Float32Array(n).fill(NaN), hi: new Float32Array(n).fill(NaN), level: new Float32Array(n).fill(NaN) };
  line.flow.set(q); line.level.set(h);
  const hold = () => { for (const [v, last] of [[line.flow, lq], [line.level, lh]] as const) if (last >= 0 && last + HELD >= q.length) for (let i = last + 1; i <= q.length; i++) if (!Number.isFinite(v[i])) v[i] = v[last]!; };
  if (!forecast) { hold(); return line; }
  const at = lq >= 0 ? between(forecast.q, forecast.from, forecast.step, from + lq) : NaN;
  const off = lq >= 0 && q[lq]! > 0 && at > 0 ? Math.min(Math.log(MOST), Math.max(-Math.log(MOST), Math.log(q[lq]! / at))) : 0;
  const meets = lq >= 0 && lh >= 0 && g.rate && q[lq]! > 0 && Number.isFinite(h[lq]) ? h[lq]! - levelFromFlow(g.rate, q[lq]!) : 0;
  for (let i = lq + 1; i < n; i++) {
    const f = Math.exp(off * Math.exp(-(i - Math.max(0, lq)) / CARRY)), read3 = [forecast.q, forecast.lo, forecast.hi].map((v) => between(v, forecast.from, forecast.step, from + i) * f);
    if (!Number.isFinite(read3[0])) continue;
    [line.flow[i], line.lo[i], line.hi[i]] = [read3[0]!, Math.min(read3[0]!, read3[1]!), Math.max(read3[0]!, read3[2]!)];
    if (g.rate && read3[0]! > 0 && !Number.isFinite(line.level[i])) line.level[i] = levelFromFlow(g.rate, read3[0]!) + meets;
    line.end = from + i;
    line.issued = forecast.issued;
  }
  hold();
  return line;
}

/** The line's value at a time (ms), blended between its hours; NaN outside, and before the gauge's readings have come. */
export function lineAt(line: GaugeLine | undefined, of: 'flow' | 'lo' | 'hi' | 'level', t: number): number {
  if (!line) return NaN;
  const v = line[of], x = t / HOUR - line.from, i = Math.floor(x);
  if (!(i >= 0) || i >= v.length) return NaN;
  const a = v[i]!, b = v[i + 1];
  return x === i || b === undefined || !Number.isFinite(b) ? a : a + (b - a) * (x - i);
}
/** How a level reads where this gauge's flow is `q`, set to meet its last reading; NaN without a fit. */
export function levelAtFlow(g: RiverGauge, line: GaugeLine, q: number): number {
  if (!g.rate || !(q > 0)) return NaN;
  const i = line.read - line.from, was = line.flow[i], h = line.level[i];
  return levelFromFlow(g.rate, q) + (was !== undefined && was > 0 && Number.isFinite(h) ? h! - levelFromFlow(g.rate, was) : 0);
}
/** The change of flow over the day after a time (%); NaN where the day is not covered. */
export function changeAt(line: GaugeLine | undefined, t: number): number {
  if (!line) return NaN;
  const a = lineAt(line, 'flow', t), b = lineAt(line, 'flow', t + 24 * HOUR);
  return a > 0 && Number.isFinite(b) && t / HOUR + 24 <= line.end ? (b / a - 1) * 100 : NaN;
}
