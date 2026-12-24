// The Sun layer: the UV index at the ground for the hour under the cursor
// (with the forecast clouds, or for a clear sky), and the sun and moon at the
// pin: sunrise and sunset, first and last light, the moon's rise, set and
// phase. Fills the template's slots from what the app holds (core/sun/state)
// and from the astronomy worked out on the phone (core/sun/astro); never sees
// a provider. No v8 design exists: every slot is the plainest version built
// from the shell's existing parts.
import { moonAltitude, moonDay, moonPhase, sunAltitude, sunDay, SUN_HORIZON } from '../../core/sun/astro';
import { UV_STOPS, uvCategory, uvPosition } from '../../core/sun/uv';
import { pinBreakdown, snowOn, sunState, uvIndexAt, uvShown, uvValue, type SunState } from '../../core/sun/state';
import { lightSpans, type Light } from '../../core/sun/shade';
import { dayStart } from '../../core/time/window';
import { formatClock, formatCursorTime, formatTimeRange, formatUvIndex } from '../../core/units/format';
import { formatRunAge } from '../../core/time/run-age';
import type { Bars, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting, WindowSummary } from '../contract';
import { timeBins } from '../../core/time/bins';
import { uvColor, uvGradient } from './fill';
import type { RouteInUse } from '../../core/routes/weather';
import { stretches } from '../../core/routes/along';
import { breakdown } from '../../core/sun/correction';
import type { AlongChart } from '../contract';
import { method, sources } from './method';

export { uvRenderStyle, uvDrawField } from './fill';

export const id = 'sun';
export const title = 'Sun';

export const SETTINGS: Setting[] = [
  // Kaden, Dec 13, 2026: the map shows the model's UV or the corrected one (height and snow).
  {
    key: 'uv', title: 'Map shows', kind: 'segmented', default: 'corrected',
    options: [{ value: 'corrected', label: 'Corrected UV' }, { value: 'model', label: 'Model UV' }],
  },
  {
    key: 'sky', title: 'SKY', kind: 'segmented', default: 'clouds',
    options: [{ value: 'clouds', label: 'With clouds' }, { value: 'clear', label: 'Clear sky' }],
  },
  // Kaden, Dec 13, 2026: rays from the pin to sunrise, sunset and the sun now; the same for the moon.
  { key: 'arrows', title: 'Sun and moon directions at the pin', kind: 'toggle', default: true },
];

const clearOn = (settings: Record<string, string | boolean>) => settings.sky === 'clear';
const correctedOn = (settings: Record<string, string | boolean>) => settings.uv !== 'model';

export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-scale';
  el.setAttribute('aria-label', 'UV index from 1 to 11 and over: Low 1 to 2, Moderate 3 to 5, High 6 to 7, Very high 8 to 10, Extreme 11 and over');
  const unit = doc.createElement('span');
  unit.className = 'legend-unit';
  unit.textContent = 'UV index';
  const scale = doc.createElement('span');
  scale.className = 'legend-track';
  const bar = doc.createElement('span');
  bar.className = 'legend-bar legend-bar-wide';
  bar.style.background = uvGradient();
  const ticks = doc.createElement('span');
  ticks.className = 'legend-ticks';
  for (const v of [1, 3, 6, 8, 11]) {
    const t = doc.createElement('span');
    t.style.setProperty('--at', `${uvPosition(v) * 100}%`);
    t.textContent = v === 11 ? '11+' : String(v);
    ticks.append(t);
  }
  scale.append(bar, ticks);
  el.append(unit, scale);
  return el;
}

/** The pin's place, from the state the app sets. */
const pinAt = (s: SunState) => s.pin;

/** The sun's day at the pin holding t (the place's days). */
function dayAt(t: Date, lat: number, lon: number) {
  const start = dayStart(t);
  const end = dayStart(new Date(start.getTime() + 36 * 3_600_000));
  return { start, end, sun: sunDay(start, lat, lon, end), moon: moonDay(start, lat, lon, end) };
}

const isDark = (t: Date, lat: number, lon: number) => sunAltitude(t, lat, lon) < SUN_HORIZON;

export function readout(settings: Record<string, string | boolean>): Readout {
  const s = sunState();
  const p = pinAt(s);
  const t = s.cursor;
  if (!p || !t) return { value: '…' };
  const clear = clearOn(settings);
  const fix = correctedOn(settings);
  const i = uvIndexAt(s.series, t);
  const v = uvShown(s, i, clear, fix);
  const day = dayAt(t, p.lat, p.lon);
  if (isDark(t, p.lat, p.lon)) {
    const next = day.sun.rise && day.sun.rise > t ? `rises ${formatClock(day.sun.rise)}` : day.sun.set && day.sun.set < t ? 'set ' + formatClock(day.sun.set) : '';
    return { value: 'Sun down', note: next || undefined };
  }
  if (v === null) return { value: s.problem ?? (s.series ? '–' : '…'), note: day.sun.set ? `sets ${formatClock(day.sun.set)}` : undefined };
  const other = uvShown(s, i, clear, !fix);
  return {
    value: `UV ${formatUvIndex(v)} · ${uvCategory(v).name}`,
    note: `${fix ? 'corrected' : 'model'}${other !== null ? ` · ${fix ? 'model' : 'corrected'} ${formatUvIndex(other)}` : ''} · ${clear ? 'clear sky' : 'with clouds'} · ${s.source?.short ?? 'GFS'} ${s.source?.gridKm ?? 13} km`,
    color: v < UV_STOPS[0]!.value ? undefined : uvColor(v),
  };
}

export function summary(start: Date, end: Date, settings: Record<string, string | boolean>): WindowSummary {
  const s = sunState();
  const ser = s.series;
  const clear = clearOn(settings);
  const fix = correctedOn(settings);
  const p = pinAt(s);
  if (!ser) return { kind: 'whole', lines: [s.problem ?? '…'], label: '' };
  const at = (i: number) => uvShown(s, i, clear, fix);
  const idx = ser.times.flatMap((t, i) => (t >= start && t <= end && at(i) !== null ? [i] : []));
  if (!idx.length) return { kind: 'whole', lines: ['–'], label: 'Outside the model’s hours' };
  const peak = idx.reduce((a, b) => (at(b)! > at(a)! ? b : a));
  const top = at(peak)!;
  const range = formatTimeRange(ser.times[idx[0]!]!, ser.times[idx[idx.length - 1]!]!);
  const lines = [`UV up to ${formatUvIndex(top)} · ${uvCategory(top).name}`];
  if (p) {
    const d = dayAt(new Date((start.getTime() + end.getTime()) / 2), p.lat, p.lon).sun;
    if (d.rise && d.set) lines.push(`Sun ${formatClock(d.rise)} to ${formatClock(d.set)}`);
  }
  return { kind: 'whole', lines, label: `Peak ${formatCursorTime(ser.times[peak]!)} · ${range}` };
}

const css = (ctx: CanvasRenderingContext2D, name: string, fallback: string) => getComputedStyle(ctx.canvas).getPropertyValue(name).trim() || fallback;

/**
 * Hourly bars of the UV with clouds, in the map's colours, and the clear-sky
 * UV as a line over them: the gap between them is what the clouds take away.
 * Corrected or the model's, as the map shows.
 * A dashed guide at 3 and 6 (Moderate and High) when the values reach them.
 */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const s = sunState();
  const ser = s.series;
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const at = (i: number, clear = false) => uvShown(s, i, clear, s.corrected);
  const idx = ser ? ser.times.flatMap((t, i) => (x(t.getTime()) >= -w * 0.05 && x(t.getTime()) <= w * 1.05 && at(i) !== null ? [i] : [])) : [];
  const muted = css(ctx, '--ink-2', '#A9B1BA');
  if (!ser || !idx.length) {
    ctx.fillStyle = muted;
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(!ser ? (s.problem ?? 'Loading the UV at the pin…') : 'No UV for these hours', w / 4, h / 2);
    return;
  }
  const top = 14;
  const max = Math.max(4, ...idx.map((i) => Math.max(at(i)!, at(i, true) ?? 0))) * 1.08;
  const y = (v: number) => h - (Math.min(v, max) / max) * (h - top);
  // Each step's bar runs to the next step (hourly, then every 3 hours).
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k]!;
    const v = at(i)!;
    if (v < 0.05) continue;
    const from = ser.times[i]!.getTime();
    const to = ser.times[i + 1]?.getTime() ?? from + 3_600_000;
    const left = x(from), right = x(Math.min(to, from + 3 * 3_600_000));
    const gap = right - left > 4 ? 1 : 0;
    const by = y(v);
    ctx.fillStyle = v < UV_STOPS[0]!.value ? css(ctx, '--ink-3', '#8A939D') : uvColor(v);
    ctx.fillRect(left + gap / 2, Math.min(by, h - 1), Math.max(1, right - left - gap), Math.max(1, h - by));
  }
  // The clear-sky UV: a line along the tops it would reach.
  ctx.strokeStyle = css(ctx, '--ink-1', '#E6EAEE');
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let started = false;
  for (const i of idx) {
    const c = at(i, true);
    if (c === null) { started = false; continue; }
    const px = x(ser.times[i]!.getTime() + 1_800_000), py = y(c);
    if (started) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    started = true;
  }
  ctx.stroke();
  ctx.strokeStyle = ctx.fillStyle = muted;
  ctx.font = `500 11px ${getComputedStyle(ctx.canvas).fontFamily}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  for (const g of [3, 6, 8, 11]) {
    if (g > max) continue;
    const gy = Math.round(y(g)) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    ctx.fillText(String(g), w - 4, gy - 1);
  }
  ctx.setLineDash([]);
}

/** A UV value's colour, or a quiet grey under the scale's first step. */
const shade = (v: number) => (v < UV_STOPS[0]!.value ? 'rgba(255,255,255,0.28)' : uvColor(v));

/** The card's bars (Round 5): the highest UV in each bar, a dashed box to what a clear sky would give. */
export function bars(start: Date, end: Date, binHours: number, settings: Record<string, string | boolean>): Bars | null {
  const s = sunState();
  const ser = s.series;
  if (!ser) return null;
  const fix = correctedOn(settings);
  const clear = clearOn(settings);
  const bins = timeBins(ser.times, start, end, binHours).map((b) => {
    const v = b.idx.map((i) => uvShown(s, i, clear, fix)).filter((x): x is number => x !== null);
    const c = b.idx.map((i) => uvShown(s, i, true, fix)).filter((x): x is number => x !== null);
    if (!v.length) return { start: b.start, end: b.end, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
    const hi = Math.max(...v);
    const ghost = c.length ? Math.max(...c) : undefined;
    return { start: b.start, end: b.end, lo: 0, hi: hi < 0.05 ? 0 : hi, label: hi < 0.05 ? '' : formatUvIndex(hi), colorLo: shade(hi), colorHi: shade(hi), ...(ghost !== undefined && ghost >= 0.05 && !clear ? { ghost } : {}) };
  });
  if (!bins.length) return null;
  return {
    bins, min: 0, max: Math.max(3, ...bins.filter((b) => Number.isFinite(b.hi)).map((b) => Math.max(b.hi, ('ghost' in b ? b.ghost : 0) ?? 0))) * 1.08,
    caption: `Each bar: highest UV in ${binHours} h${clear ? '' : ' · dashed box = clear sky'}`,
  };
}

/** Beside the big number: what a clear sky would give now, and the sun's day. */
export function facts(settings: Record<string, string | boolean>): Fact[] {
  const s = sunState();
  const p = pinAt(s);
  const t = s.cursor;
  if (!p || !t) return [];
  const c = isDark(t, p.lat, p.lon) ? null : uvShown(s, uvIndexAt(s.series, t), true, correctedOn(settings));
  const day = dayAt(t, p.lat, p.lon);
  const rise = day.sun.rise, set = day.sun.set;
  return [
    { label: 'Clear sky', value: c === null ? '–' : formatUvIndex(c) },
    { label: 'Sun', value: rise && set ? `${formatClock(rise)} – ${formatClock(set)}` : rise ? `up ${formatClock(rise)}` : set ? `down ${formatClock(set)}` : '–' },
  ];
}

/** The card's big number: the UV at the pin now, with its category in the chip. */
export function hero(settings: Record<string, string | boolean>): Hero | null {
  const s = sunState();
  const p = pinAt(s);
  const t = s.cursor;
  if (!p || !t) return null;
  if (isDark(t, p.lat, p.lon)) return { value: '0', unit: 'UV', chip: { text: 'Sun down', color: 'var(--ink-2)' } };
  const v = uvShown(s, uvIndexAt(s.series, t), clearOn(settings), correctedOn(settings));
  if (v === null) return null;
  // Say when clouds take a good part of what a clear sky would give.
  const c = clearOn(settings) ? null : uvShown(s, uvIndexAt(s.series, t), true, correctedOn(settings));
  const cloudy = c !== null && c >= 0.5 && v < c * 0.75;
  return { value: formatUvIndex(v), unit: 'UV', chip: { text: `${uvCategory(v).name}${cloudy ? ' · cloudy' : ''}`, color: shade(v) } };
}

/**
 * The corrected UV as a sum (Kaden, Dec 13 and 15 2026): the model's value,
 * plus what the height adds, plus what the snow adds.
 */
function sumCard(s: SunState, i: number, clear: boolean): Card | null {
  const b = pinBreakdown(s, i, clear);
  if (!b) return null;
  const hAdd = b.model * (b.height - 1);
  const sAdd = b.total - b.model - hAdd;
  const plus = (x: number) => `${x < 0 ? '−' : '+'}${formatUvIndex(Math.abs(x))}`;
  return {
    kind: 'sum', title: 'Corrected UV',
    total: { label: 'Corrected', text: formatUvIndex(b.total), color: shade(b.total) },
    base: { label: s.source?.short ?? 'Model', text: formatUvIndex(b.model), color: shade(b.model) },
    factors: [{ label: 'Height', text: plus(hAdd) }, { label: 'Snow', text: plus(sAdd) }],
  };
}

/** The sun and moon in the sky over the cursor's day, 6 AM to midnight. */
function skyCard(t: Date, lat: number, lon: number): Card {
  const d0 = dayStart(t);
  const start = new Date(d0.getTime() + 6 * 3_600_000);
  const step = 10;
  const n = (18 * 60) / step + 1;
  const times = Array.from({ length: n }, (_, k) => new Date(start.getTime() + k * step * 60_000));
  const day = dayAt(t, lat, lon);
  const ph = moonPhase(t);
  const marks: { time: Date; text: string; body: 'sun' | 'moon' }[] = [];
  if (day.sun.rise) marks.push({ time: day.sun.rise, text: `↑ ${formatClock(day.sun.rise)}`, body: 'sun' });
  if (day.sun.set) marks.push({ time: day.sun.set, text: `↓ ${formatClock(day.sun.set)}`, body: 'sun' });
  if (day.moon.rise) marks.push({ time: day.moon.rise, text: `↑ ${formatClock(day.moon.rise)}`, body: 'moon' });
  if (day.moon.set) marks.push({ time: day.moon.set, text: `↓ ${formatClock(day.moon.set)}`, body: 'moon' });
  const sunAlt = times.map((x) => sunAltitude(x, lat, lon));
  const peak = sunAlt.reduce((a, v, k) => (v > sunAlt[a]! ? k : a), 0);
  return {
    kind: 'sky', title: 'Sun and moon in the sky', meta: 'height above the horizon',
    start, stepMinutes: step, cursor: t, sun: sunAlt, moon: times.map((x) => moonAltitude(x, lat, lon)),
    moonLit: ph.lit, waxing: ph.phase < 0.5,
    marks, sunColor: UV_STOPS[2]!.color,
    key: { sun: `Sun · ${Math.round(sunAlt[peak]!)}° up at ${formatClock(times[peak]!)}`, moon: `Moon · ${Math.round(ph.lit * 100)}% ${ph.phase < 0.5 ? 'growing' : 'shrinking'}` },
  };
}

const LIGHT = { sun: 'sun', trees: 'partial', mountain: 'shade', building: 'shade', down: 'shade' } as const satisfies Record<Light, 'sun' | 'partial' | 'shade'>;
const LIGHT_NAME = { sun: 'Full sun', partial: 'Partial shade', shade: 'Full shade' } as const;
/** Times to a row before the rest are left to the strip. */
const MOST_TIMES = 3;

/** Sun or shade at the pin, from sunrise to sunset (Kaden, Dec 24 2026). */
function shadeCard(s: SunState, t: Date, lat: number, lon: number): Card | null {
  const title = 'Sun or shade here';
  if (!s.around) return { kind: 'status', icon: 'info', text: 'Working out what shades the pin…' };
  if (s.around === 'unknown') return null;
  const { sun: d } = dayAt(t, lat, lon);
  if (!d.rise || !d.set || d.set <= d.rise) return null;
  const spans = lightSpans(d.rise, d.set, lat, lon, s.around).filter((x) => x.light !== 'down');
  if (!spans.length) return null;
  const at = spans.find((x) => t >= x.from && t < x.to);
  const by = { sun: '', trees: ', in the forest', mountain: ', behind the mountain', building: ', behind a building', down: '' };
  const kinds = (['sun', 'partial', 'shade'] as const).filter((k) => spans.some((x) => LIGHT[x.light] === k));
  // The same kind of shade from two things is one stretch on the strip.
  const joined = spans.reduce<{ from: Date; to: Date; light: 'sun' | 'partial' | 'shade' }[]>((out, x) => {
    const last = out.at(-1), light = LIGHT[x.light];
    if (last?.light === light) last.to = x.to; else out.push({ from: x.from, to: x.to, light });
    return out;
  }, []);
  return {
    kind: 'shade', title, now: at ? `${LIGHT_NAME[LIGHT[at.light]]}${by[at.light]}` : 'Sun down',
    start: new Date(d.rise.getTime() - 30 * 60_000), end: new Date(d.set.getTime() + 30 * 60_000), cursor: t, spans: joined, sunColor: UV_STOPS[2]!.color,
    totals: kinds.map((k) => {
      const own = joined.filter((x) => x.light === k), longest = [...own].sort((a, b) => b.to.getTime() - b.from.getTime() - (a.to.getTime() - a.from.getTime())).slice(0, MOST_TIMES);
      return { light: k, label: LIGHT_NAME[k], text: own.filter((x) => longest.includes(x)).map((x) => `${formatClock(x.from)} – ${formatClock(x.to)}`).join(', ') };
    }),
    note: 'If the sky is clear',
  };
}

/** The pin's corrected UV, one factor at a time (Kaden, Dec 13, 2026). */
export function details(ctx: DetailContext): Card[] {
  const s = sunState();
  const t = ctx.cursor;
  const p = pinAt(s);
  const clear = clearOn(ctx.settings);
  const fix = correctedOn(ctx.settings);
  const cards: Card[] = [];
  if (!p) return [{ kind: 'status', icon: 'info', text: 'Place a pin to see the sun and the moon there' }];
  const ser = s.series;
  const i = uvIndexAt(ser, t);
  const v = uvShown(s, i, clear, fix);
  // Round 5 (Kaden, Dec 15 2026): the sum under the bars, then the sun and moon in the sky.
  if (!isDark(t, p.lat, p.lon) && v !== null && fix) {
    const card = sumCard(s, i, clear);
    if (card) cards.push(card);
  } else if (v === null && !isDark(t, p.lat, p.lon)) {
    cards.push({ kind: 'status', icon: 'info', text: s.problem ?? (ser ? `No UV value for ${formatCursorTime(t)}` : 'Loading the UV at the pin…') });
  }
  const shade = shadeCard(s, t, p.lat, p.lon);
  if (shade) cards.push(shade);
  cards.push(skyCard(t, p.lat, p.lon));
  return cards;
}

/** In view: the highest UV on screen, and where. */
export function inView(nameAt: (lon: number, lat: number) => string | null): string | null {
  const s = sunState();
  if (!s.view.length) return null;
  const top = s.view.reduce((a, b) => (b.value > a.value ? b : a));
  if (top.value < 0.5) return 'In view: no UV at this hour';
  const name = nameAt(top.lon, top.lat);
  return `In view: UV up to ${formatUvIndex(top.value)} (${uvCategory(top.value).name})${name ? ` near ${name}` : ''}`;
}

export function footer(now = new Date()): string[] {
  const s = sunState();
  const lines: string[] = [];
  if (s.source) lines.push(`UV: ${s.source.label} · ${s.source.gridKm} km${s.run ? ` · ${formatRunAge(s.run, now)}` : ''}`);
  lines.push('Sun, moon and shade worked out on the phone');
  return lines;
}

export const SETTINGS_NOTE = 'The UV index is NOAA’s GFS model (13 km, hourly to 5 days, then every 3 hours), through Open-Meteo: with the forecast clouds, or what a clear sky would give. It is the only model in the app’s set that forecasts UV. The model gives it at its own smoothed ground; Corrected UV adds about 10% per 1,000 m above that ground, from the terrain, and up to 25% when the land around is under snow (above the local snow line from HRDPS’s snow depth, then GFS’s after two days). Colours follow the international UV index scale (Low, Moderate, High, Very high, Extreme). Sunrise, sunset, the moon and its phase, and their directions around the pin (dashed: rise and set; solid with a dot: where it is at the time shown), are worked out on the phone for any place and day, with or without signal. The UV needs a connection.';

/**
 * Along the route (Round 9): the UV at each point when the walker is there,
 * the pin's model value corrected for the point's own height above the
 * model's ground and for the snow around (core/sun/correction.ts), the
 * highest on each stretch; the dashed box is what a clear sky would give.
 */
function along(route: RouteInUse, settings: Record<string, string | boolean>): AlongChart | null {
  const s = sunState();
  if (!s.series) return null;
  const ground = s.adjust?.ground ?? null;
  const at = (p: RouteInUse['points'][number]) => {
    const i = uvIndexAt(s.series, p.t);
    const v = uvValue(s.series, i, false);
    if (v === null) return NaN;
    if (!correctedOn(settings)) return v;
    return breakdown(v, ground === null ? null : p.e - ground, snowOn(s, p.t)?.share ?? null).total;
  };
  const bars = stretches(route).map((x) => {
    const hi = Math.max(0, ...x.points.map((p) => at(p)).filter(Number.isFinite));
    return { from: x.from, to: x.to, hi, label: hi < 0.05 ? '' : formatUvIndex(hi), color: hi < 0.05 ? undefined : shade(hi) };
  });
  const top = Math.max(...bars.map((b) => b.hi));
  const lo = Math.min(...bars.map((b) => b.hi));
  return {
    value: top < 0.05 ? 'No UV along the route' : `UV ${formatUvIndex(lo)} to ${formatUvIndex(top)}`,
    bars,
    caption: 'The highest UV when you are there',
  };
}

export const sun: LayerSlots = {
  method,
  methodSources: sources,
  id,
  ownData: true,
  title,
  swatches: [uvGradient()],
  pinNeeds: [],
  saveNeeds: [],
  chartLabel: 'UV index at the pin across the window: hourly bars with the forecast clouds, in the map’s colours, and a line for a clear sky. Drag to move through time.',
  legend,
  scale: () => ({ bars: [uvGradient()], low: 'UV 1', high: '11+' }),
  readout: (_pin, _i, settings) => readout(settings),
  summary: (_pin, start, _cursor, end, settings) => summary(start, end, settings),
  drawChart: (ctx, w, h, _pin, start, end) => drawChart(ctx, w, h, start, end),
  along: (_pin, route, settings) => along(route, settings),
  bars: (_pin, start, end, binHours, settings) => bars(start, end, binHours, settings),
  hero: (_pin, _i, settings) => hero(settings),
  facts: (_pin, _i, _start, _end, settings) => facts(settings),
  binOptions: [1, 3, 6],
  details,
  inView: (view) => inView(view.nameAt),
  footer: (ctx) => footer(ctx.now),
  settings: SETTINGS,
  settingsNote: SETTINGS_NOTE,
};
