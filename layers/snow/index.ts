// The Snow layer (Kaden, Dec 25 2026): how deep the snow lies and what
// changes it, past, now and ahead. One bar chart shows both: a bar's length
// is what its hours change, its place is the depth. The map shows either one
// (the switch over the map). Everything that changes the depth counts: snow
// and rain, wind, settling, sun and warmth, and what goes into the air
// (core/snow/budget.ts). Reads what the app holds (core/snow/state.ts) and
// the pin's series; never sees a provider.
import type { AlongChart, Bars, Bin, Card, DetailContext, LayerSlots, PinData, Readout, Setting } from '../contract';
import { bandHeight } from '../../core/elevation/bands';
import { stretches } from '../../core/routes/along';
import type { RouteInUse } from '../../core/routes/weather';
import { FACTORS, FLAT, type Factor, type Slope } from '../../core/snow/budget';
import { depthAt } from '../../core/snow/ground-depth';
import { barHolding, changeOver, depthOf, snowAtHeights, wholeParts, type Known, type SnowSeries } from '../../core/snow/place';
import { snowState } from '../../core/snow/state';
import { timeBins } from '../../core/time/bins';
import { dayStart } from '../../core/time/window';
import { formatCmNumber, formatCmSigned, formatCursorTime, unitLabel, unitSystem } from '../../core/units/format';
import { PROFILE_RH_VARIABLES, PROFILE_VARIABLES, WIND_LEVEL_VARIABLES, WIND_SURFACE_VARIABLES, type VariableName } from '../../core/vocabulary';
import { changeColour, changeGradient, changeTicks, depthColour, depthGradient, depthTicks } from './fill';
import { method, sources } from './method';

export { snowDrawField, snowRenderStyle } from './fill';

const H = 3_600_000;
const NAMES: Record<Factor, string> = { snow: 'New snow', wind: 'Wind', settling: 'Settling', rain: 'Rain', warmth: 'Sun and warmth', air: 'Into the air' };
/** The slope directions chart is for slopes this steep (metres up per metre along: 30°). */
const STEEP = Math.tan(Math.PI / 6);
/** The directions a slope faces, from the bottom row up, with which way that is. */
const FACING: [string, number, number][] = [['North west', -1, 1], ['West', -1, 0], ['South west', -1, -1], ['South', 0, -1], ['South east', 1, -1], ['East', 1, 0], ['North east', 1, 1], ['North', 0, 1]];
/** Flatter ground than this faces nowhere (metres per metre). */
const FLATTISH = 0.09;
/** Heights of the height chart: this many rows, from the valley to above the trees and the pin. */
const ROWS = 11;

const settings: Setting[] = [
  { key: 'shown', title: 'Map shows', kind: 'segmented', default: 'depth', options: [{ value: 'depth', label: 'Depth' }, { value: 'change', label: 'Change' }] },
];
const needs: VariableName[] = [
  'precipitation', 'snowfall_water_equivalent', 'temperature_2m', 'relative_humidity_2m',
  ...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES, ...WIND_SURFACE_VARIABLES, ...WIND_LEVEL_VARIABLES,
];

/** Whole centimetres (or inches), and "<1" for a trace. */
const deep = (m: number) => { const cm = m * 100; return cm > 0.05 && cm < 1 ? '<1' : formatCmNumber(cm, unitSystem(), true); };
const signed = (m: number) => formatCmSigned(m * 100);
const withUnit = (text: string) => `${text} ${unitLabel('snow')}`;

// ---- the snow at the pin and around it, worked out once for the same weather

const kept = new Map<string, { inputs: unknown[]; out: (SnowSeries | null)[] }>();
/** The snow at several heights at the pin (or at points of a route), kept while nothing it is worked out from changes. */
function snowAt(key: string, pin: PinData, places: { z: number; slope: Slope; lon: number; lat: number }[]): (SnowSeries | null)[] {
  const st = snowState(), s = pin.series;
  if (!s || !st.field || !st.at) return places.map(() => null);
  const inputs = [s, st.field, st.at, pin.sky, st.ground, JSON.stringify(places)];
  const had = kept.get(key);
  if (had && had.inputs.every((x, i) => x === inputs[i])) return had.out;
  const known = places.map((p): Known | null => { const depth = depthAt(st.field!, p.lon, p.lat, p.z); return depth === null ? null : { depth, at: st.at! }; });
  const out = snowAtHeights(s, places.map((p) => p.z), known, { ground: st.ground, slopes: places.map((p) => p.slope), sky: pin.sky });
  kept.set(key, { inputs, out });
  return out;
}
const height = (pin: PinData) => Math.max(0, pin.elevation ?? 0);
function atPin(pin: PinData): SnowSeries | null {
  const p = snowState().pin;
  return p && pin.elevation !== null ? snowAt('pin', pin, [{ z: height(pin), slope: snowState().slope ?? FLAT, ...p }])[0]! : null;
}
/** The bar holding the time looked at, as the map and the card count it. */
function bar(): [number, number] {
  const st = snowState(), t = (st.cursor ?? new Date()).getTime();
  return barHolding(t, dayStart(new Date(t)).getTime(), st.barHours);
}
const barWords = () => `in ${snowState().barHours} h`;

// ---- the card

function hero(pin: PinData) {
  const s = atPin(pin), d = depthOf(s, (snowState().cursor ?? new Date()).getTime());
  if (d === null) return null;
  const c = changeOver(s, ...bar());
  return { value: deep(d), unit: unitLabel('snow'), ...(c ? { chip: { text: `${withUnit(signed(c.to - c.from))} ${barWords()}`, color: changeColour((c.to - c.from) * 100) } } : {}) };
}

function readout(pin: PinData, set: Record<string, string | boolean>): Readout {
  const st = snowState(), s = atPin(pin), d = depthOf(s, (st.cursor ?? new Date()).getTime());
  if (d === null) return { value: st.problem ?? (pin.series && s ? '–' : '…') };
  const c = changeOver(s, ...bar()), change = c ? c.to - c.from : null;
  if (set.shown === 'change') return { value: change === null ? '–' : withUnit(signed(change)), note: `${barWords()} · ${withUnit(deep(d))} deep`, color: change === null ? undefined : changeColour(change * 100) };
  return { value: withUnit(deep(d)), note: change === null ? undefined : `${signed(change)} ${barWords()}`, color: depthColour(d * 100) };
}

function facts(pin: PinData) {
  const s = atPin(pin), t = (snowState().cursor ?? new Date()).getTime();
  const say = (from: number, to: number) => { const c = changeOver(s, from, to); return c && c.end.getTime() - c.start.getTime() >= 23 * H ? withUnit(signed(c.to - c.from)) : '–'; };
  return [{ label: 'Last 24 h', value: say(t - 24 * H, t) }, { label: 'Next 24 h', value: say(t, t + 24 * H) }];
}

/** The snow's depth at the end of these hours, and what they change it by; null where it is not known. */
export function depthOver(pin: PinData, start: Date, end: Date): { depth: string; change: string; unit: string; cm: number } | null {
  const c = changeOver(atPin(pin), start.getTime(), end.getTime());
  return c && { depth: deep(c.to), change: signed(c.to - c.from), unit: unitLabel('snow'), cm: Math.max(c.from, c.to) * 100 };
}

/** Lines across the chart at round depths, in the unit shown. */
function levelsBetween(lo: number, hi: number): { at: number; text: string }[] {
  const unit = unitSystem() === 'imperial' ? 2.54 : 1, a = lo / unit, b = hi / unit;
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find((x) => (b - a) / x <= 3.5) ?? 500, out = [];
  for (let v = Math.ceil(a / step) * step; v <= b; v += step) out.push({ at: v * unit, text: String(v) });
  return out;
}

function bars(pin: PinData, start: Date, end: Date, binHours: number): Bars | null {
  const s = atPin(pin);
  if (!s) return null;
  const bins = timeBins([], start, end, binHours).map((b): Bin => {
    const c = changeOver(s, b.start.getTime(), b.end.getTime());
    // A bar the hours cover less than half of says nothing.
    if (!c || c.end.getTime() - c.start.getTime() < (binHours * H) / 2) return { start: b.start, end: b.end, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
    const from = c.from * 100, to = c.to * 100, color = changeColour(to - from);
    return { start: b.start, end: b.end, lo: Math.min(from, to), hi: Math.max(from, to), label: Math.abs(to - from) < 0.5 ? '' : formatCmSigned(to - from), colorLo: color, colorHi: color };
  });
  const known = bins.filter((b) => Number.isFinite(b.hi));
  if (!known.length) return null;
  const hi = Math.max(...known.map((b) => b.hi)), lo = Math.min(...known.map((b) => b.lo));
  const room = Math.max(3, (hi - lo) * 0.06);
  const min = Math.max(0, lo - room), max = Math.max(hi + room, min + 10);
  return { bins, min, max, levels: levelsBetween(min, hi), caption: `Each bar: depth in ${unitLabel('snow')}, before and after ${binHours} h` };
}

// ---- card up

function sumCard(ctx: DetailContext): Card {
  const st = snowState(), title = `What changes it ${barWords()}`, c = changeOver(atPin(ctx.pin), ...bar());
  if (!c) return { kind: 'sum', title, message: st.problem ?? (ctx.pin.series && st.field ? 'No forecast for these hours.' : 'Still loading.') };
  const w = wholeParts(c, unitSystem() === 'imperial' ? 2.54 : 1);
  return {
    kind: 'sum', title, meta: unitLabel('snow'),
    total: { label: formatCursorTime(c.end), text: deep(w.to / 100), color: depthColour(w.to) ?? 'var(--fill-control)' },
    base: { label: formatCursorTime(c.start), text: deep(w.from / 100), color: depthColour(w.from) ?? 'var(--fill-control)' },
    factors: FACTORS.map((f) => ({ label: NAMES[f], text: formatCmSigned(w.by[f]) })),
  };
}

/** Each row's snow through the bars: coloured by its change, said with its depth. */
function cellsOf(rows: (SnowSeries | null)[], bins: { start: Date; end: Date }[]) {
  return rows.map((s) => bins.map((b) => {
    const c = changeOver(s, b.start.getTime(), b.end.getTime());
    if (!c) return { color: '', text: 'No forecast' };
    const from = c.from * 100, to = c.to * 100;
    if (from < 1 && to < 1) return { color: 'var(--fill-control)', text: 'Bare ground' };
    return { color: changeColour(to - from), text: `${withUnit(deep(c.to))}, ${formatCmSigned(to - from)}` };
  }));
}

function details(ctx: DetailContext): Card[] {
  const out: Card[] = [sumCard(ctx)], p = snowState().pin, z = height(ctx.pin);
  const s = atPin(ctx.pin);
  if (!s || !p) return out;
  const binHours = ctx.binHours ?? 12, bins = timeBins([], ctx.start, ctx.end, binHours), times = bins.map((b) => b.start);
  const alpine = { ...ctx.bands, approximate: true as const };
  const low = Math.min(z, bandHeight(alpine, 'Valley')), high = Math.max(z, bandHeight(alpine, 'Alpine'));
  const pinRow = high > low ? Math.round(((z - low) / (high - low)) * (ROWS - 1)) : 0;
  const heights = Array.from({ length: ROWS }, (_, k) => (k === pinRow ? z : low + ((high - low) * k) / (ROWS - 1)));
  const byHeight = snowAt('heights', ctx.pin, heights.map((h) => ({ z: h, slope: FLAT, ...p })));
  const lines = levelsBetween(0, Math.max(...byHeight.map((r) => Math.max(0, ...(r?.run.depth ?? [0])))) * 100).filter((l) => l.at > 0).map((l) => ({
    label: withUnit(l.text),
    // The lowest height as deep as this at the middle of each bar.
    heights: bins.map((b) => {
      const at = byHeight.map((r) => (depthOf(r, (b.start.getTime() + b.end.getTime()) / 2) ?? NaN) * 100);
      const k = at.findIndex((d) => d >= l.at);
      if (k <= 0) return null;
      return heights[k - 1]! + ((l.at - at[k - 1]!) / (at[k]! - at[k - 1]!)) * (heights[k]! - heights[k - 1]!);
    }),
  }));
  out.push({ kind: 'height-time', title: 'By height × time', times, binHours, heights, cursor: ctx.cursor, cells: cellsOf(byHeight, bins), pinRow, lines });
  const own = snowState().slope ?? FLAT;
  const facing = FACING.map(([, e, n]) => { const k = STEEP / Math.hypot(e, n); return { z, slope: { east: -e * k, north: -n * k }, ...p }; });
  const steep = Math.hypot(own.east, own.north);
  const mine = steep < FLATTISH ? -1 : FACING.reduce((best, [, e, n], k) => { const score = (x: number, y: number) => (-own.east * x - own.north * y) / Math.hypot(x, y); return score(e, n) > score(FACING[best]![1], FACING[best]![2]) ? k : best; }, 0);
  out.push({
    kind: 'height-time', title: 'By slope direction × time', meta: 'slopes of 30°, tap a cell', times, binHours, heights: FACING.map(() => z), cursor: ctx.cursor,
    cells: cellsOf(snowAt('facing', ctx.pin, facing), bins), pinRow: mine, names: FACING.map(([name]) => name),
  });
  return out;
}

/** Along the route: the number is the depth when the walker is there, the colour what the bar's hours change. */
function along(pin: PinData, route: RouteInUse): AlongChart | null {
  if (!snowState().field || !pin.series) return null;
  const parts = stretches(route).map((x) => ({ x, p: x.points[Math.floor(x.points.length / 2)]! }));
  const snow = snowAt('route', pin, parts.map(({ p }) => ({ z: p.e, slope: FLAT, lon: p.lng, lat: p.lat })));
  const span = bar(), depths = parts.map(({ p }, k) => depthOf(snow[k]!, p.t.getTime()));
  const known = depths.filter((d): d is number => d !== null);
  if (!known.length) return null;
  return {
    value: withUnit(`${deep(Math.min(...known))} to ${deep(Math.max(...known))}`),
    bars: parts.map(({ x }, k) => {
      const d = depths[k], c = changeOver(snow[k]!, ...span);
      return { from: x.from, to: x.to, label: d === null || d === undefined ? '' : deep(d), color: d && d * 100 >= 1 && c ? changeColour((c.to - c.from) * 100) : undefined };
    }),
    caption: `Number: depth in ${unitLabel('snow')} when you are there · colour: change ${barWords()}`,
  };
}

function legend(doc: Document): HTMLElement {
  const change = snowState().shown === 'change', root = doc.createElement('div');
  root.className = 'legend legend-scale';
  const unit = doc.createElement('span'), track = doc.createElement('span'), strip = doc.createElement('span'), ticks = doc.createElement('span');
  unit.className = 'legend-unit'; unit.textContent = change ? `${unitLabel('snow')} ${barWords()}` : `Depth, ${unitLabel('snow')}`;
  track.className = 'legend-track'; strip.className = 'legend-bar legend-bar-wide'; ticks.className = 'legend-ticks';
  strip.style.background = change ? changeGradient() : depthGradient();
  for (const t of change ? changeTicks() : depthTicks()) {
    const el = doc.createElement('span');
    el.style.setProperty('--at', `${t.at * 100}%`);
    el.textContent = change ? formatCmSigned(t.cm) : formatCmNumber(t.cm, unitSystem(), true);
    ticks.append(el);
  }
  track.append(strip, ticks);
  root.append(unit, track);
  return root;
}

export const snow: LayerSlots = {
  id: 'snow',
  stationReading: 'snow',
  title: 'Snow',
  menu: { group: 'snow', place: 1 },
  swatches: [depthGradient(), changeGradient()],
  method,
  methodSources: sources,
  pinNeeds: needs,
  saveNeeds: [],
  onlineOnly: true,
  ownFill: true,
  sunshine: true,
  mapSwitch: 'shown',
  binOptions: [6, 12, 24],
  binDefault: 12,
  lookback: 0.36,
  chartLabel: 'How deep the snow lies and what changes it across the window. Drag to move through time.',
  legend,
  scale: () => (snowState().shown === 'change'
    ? { bars: [changeGradient()], low: formatCmSigned(-15), high: `${formatCmSigned(50)}+ ${unitLabel('snow')}` }
    : { bars: [depthGradient()], low: formatCmNumber(1, unitSystem(), true), high: `${formatCmNumber(300, unitSystem(), true)}+ ${unitLabel('snow')}` }),
  readout: (pin, _i, set) => readout(pin, set),
  tag: ({ value, second }, set) => (set.shown === 'change'
    ? { text: second === undefined ? '–' : withUnit(formatCmSigned(second)), color: second === undefined ? undefined : changeColour(second) }
    : { text: withUnit(deep(value / 100)), color: depthColour(value) }),
  summary: (pin, start, _cursor, end) => {
    const c = changeOver(atPin(pin), start.getTime(), end.getTime());
    return c ? { kind: 'whole', lines: [`${deep(c.from)} to ${withUnit(deep(c.to))}`], label: `${signed(c.to - c.from)} in all` } : { kind: 'whole', lines: [snowState().problem ?? '…'], label: '' };
  },
  // The shell draws the bars; with none to draw, its status line says why.
  drawChart: (ctx, w, h) => ctx.clearRect(0, 0, w, h),
  hero: (pin) => hero(pin),
  facts: (pin) => facts(pin),
  bars: (pin, start, end, binHours) => bars(pin, start, end, binHours),
  along: (pin, route) => along(pin, route),
  details,
  inView: () => null,
  footer: () => {
    const st = snowState();
    const start = st.source && st.at ? `Snow on the ground: ${st.source}, ${formatCursorTime(st.at)}${st.stations ? ` · checked against ${st.stations} snow station${st.stations === 1 ? '' : 's'} nearby` : ''}` : st.problem ?? 'Finding the snow on the ground…';
    return [start, 'The hours before and after are worked out here from the weather. Wind and melt are estimates.'];
  },
  settings,
  settingsNote: 'Depth is the snow on the ground. Change is what one bar of the chart gains or loses.',
};
