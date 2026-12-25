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
import { lightAt, lightSpans, type Light, type Surroundings } from '../../core/sun/shade';
import { dayStart } from '../../core/time/window';
import { formatClock, formatCursorTime, formatHalfHours, formatTimeRange, formatUvIndex } from '../../core/units/format';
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
  // Kaden, Dec 24, 2026: "Sun or shade should be a different view". The card's own switch sets it too.
  {
    key: 'view', title: 'Card shows', kind: 'segmented', default: 'uv',
    options: [{ value: 'uv', label: 'UV' }, { value: 'light', label: 'Sun or shade' }],
  },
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
const lightView = (settings: Record<string, string | boolean>) => settings.view === 'light';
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

/** A UV value's colour, or a grey that shows on the light and the dark card under the scale's first step. */
const shade = (v: number) => (v < UV_STOPS[0]!.value ? '#8A939D' : uvColor(v));

/** The card's bars (Round 5): the highest UV in each bar, a dashed box to what a clear sky would give. */
export function bars(start: Date, end: Date, binHours: number, settings: Record<string, string | boolean>): Bars | null {
  const s = sunState();
  if (lightView(settings)) return lightBars(s, start, end, binHours);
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
  if (lightView(settings)) return lightFacts(s);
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

/** The hours the UV is known for; the sun and the shade have no end. */
function hours(settings: Record<string, string | boolean>): { from: Date; to: Date } | null {
  const times = sunState().series?.times ?? [];
  return lightView(settings) || !times.length ? null : { from: times[0]!, to: times[times.length - 1]! };
}

/** The card's big number: the UV at the pin now, with its category in the chip. */
export function hero(settings: Record<string, string | boolean>): Hero | null {
  const s = sunState();
  if (lightView(settings)) return lightHero(s);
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
 * plus what the height adds, plus what the snow adds. It is always there, so
 * the card keeps its height as time moves (Kaden, Dec 24 2026: "I think it
 * should just stay there"): in the dark the sum is of zeros, and an hour the
 * model does not reach has dashes.
 */
function sumCard(s: SunState, i: number, clear: boolean): Card {
  const title = 'Corrected UV';
  if (!s.series) return { kind: 'sum', title, message: s.problem ?? 'Loading the UV at the pin…' };
  const b = pinBreakdown(s, i, clear);
  const hAdd = b ? b.model * (b.height - 1) : 0;
  const sAdd = b ? b.total - b.model - hAdd : 0;
  const part = (x: number | undefined) => (x === undefined ? { text: '–', color: shade(0) } : { text: formatUvIndex(x), color: shade(x) });
  const plus = (x: number) => (b ? `${x < 0 ? '−' : '+'}${formatUvIndex(Math.abs(x))}` : '–');
  return {
    kind: 'sum', title,
    total: { label: 'Corrected', ...part(b?.total) },
    base: { label: s.source?.short ?? 'Model', ...part(b?.model) },
    factors: [{ label: 'Height', text: plus(hAdd) }, { label: 'Snow', text: plus(sAdd) }],
  };
}

/** The sky picture reaches this far each side of the time shown: the whole day is in it while the sun is up. */
const SKY_HOURS = 12;

/** The sun and moon in the sky around the time shown. */
function skyCard(t: Date, lat: number, lon: number): Card {
  const H = 3_600_000, step = 10;
  const start = new Date(t.getTime() - SKY_HOURS * H), end = new Date(t.getTime() + SKY_HOURS * H);
  const times = Array.from({ length: (2 * SKY_HOURS * 60) / step + 1 }, (_, k) => new Date(start.getTime() + k * step * 60_000));
  const day = dayAt(t, lat, lon);
  const ph = moonPhase(t);
  const marks: { time: Date; text: string; body: 'sun' | 'moon' }[] = [];
  // The window lies over two days at most times.
  const days = [day, ...[start, end].filter((x) => x < day.start || x >= day.end).map((x) => dayAt(x, lat, lon))];
  for (const d of days) {
    for (const [body, x] of [['sun', d.sun], ['moon', d.moon]] as const) {
      if (x.rise) marks.push({ time: x.rise, text: `↑ ${formatClock(x.rise)}`, body });
      if (x.set) marks.push({ time: x.set, text: `↓ ${formatClock(x.set)}`, body });
    }
  }
  // The scale holds still while the picture slides: the highest either stands within a day either way, in tens of degrees.
  let most = 18;
  for (let h = -24; h <= 24; h += 0.5) {
    const x = new Date(t.getTime() + h * H);
    most = Math.max(most, sunAltitude(x, lat, lon), moonAltitude(x, lat, lon));
  }
  return {
    kind: 'sky', title: 'Sun and moon in the sky', meta: 'height above the horizon',
    start, hours: 2 * SKY_HOURS, stepMinutes: step, cursor: t, top: Math.ceil((most * 1.1) / 10) * 10,
    sun: times.map((x) => sunAltitude(x, lat, lon)), moon: times.map((x) => moonAltitude(x, lat, lon)),
    moonLit: ph.lit, waxing: ph.phase < 0.5,
    marks, sunColor: UV_STOPS[2]!.color,
    key: { sun: `Sun · ${Math.round(day.sun.noonAltitude)}° up at ${formatClock(day.sun.noon)}`, moon: `Moon · ${Math.round(ph.lit * 100)}% ${ph.phase < 0.5 ? 'growing' : 'shrinking'}` },
  };
}

const LIGHT = { sun: 'sun', trees: 'partial', mountain: 'shade', building: 'shade', down: 'dark' } as const satisfies Record<Light, string>;
type Kind = (typeof LIGHT)[Light];
const LIGHT_NAME: Record<Kind, string> = { sun: 'In the sun', partial: 'Partial shade', shade: 'In the shade', dark: 'Dark' };
/** In forest the best a place gets is partial shade; elsewhere, sun. */
const best = (around: Surroundings): 'sun' | 'partial' => (around.forest ? 'partial' : 'sun');
const LIGHT_COLOR: Record<Kind, string> = { sun: UV_STOPS[2]!.color, partial: `color-mix(in srgb, ${UV_STOPS[2]!.color} 55%, var(--ink-3))`, shade: 'var(--ink-3)', dark: 'var(--stroke-strong)' };

/** Hours of sun, partial shade and full shade from one time to another. */
function lightHours(from: Date, to: Date, lat: number, lon: number, around: Surroundings, stepMinutes?: number): Record<Kind, number> {
  const out: Record<Kind, number> = { sun: 0, partial: 0, shade: 0, dark: 0 };
  for (const x of lightSpans(from, to, lat, lon, around, stepMinutes)) out[LIGHT[x.light]] += (x.to.getTime() - x.from.getTime()) / 3_600_000;
  return out;
}

/** The whole day's hours in the sun, in the shade and in the dark (Kaden, Dec 24 2026: "It also should just give totals"). */
function dayOfLight(s: SunState): { best: string; shade: string; dark: string } | null {
  if (!s.pin || !s.cursor || !s.around || s.around === 'unknown') return null;
  const { lat, lon } = s.pin, { start, end } = dayAt(s.cursor, lat, lon);
  const h = lightHours(start, end, lat, lon, s.around);
  // Rounded to half hours, and the dark is what is left, so the three make the day.
  const half = (x: number) => Math.round(x * 2) / 2;
  const main = h[best(s.around)];
  return { best: formatHalfHours(main), shade: formatHalfHours(h.shade), dark: formatHalfHours((end.getTime() - start.getTime()) / 3_600_000 - half(main) - half(h.shade)) };
}

function lightHero(s: SunState): Hero | null {
  const total = dayOfLight(s);
  if (!total || !s.pin || !s.cursor || !s.around || s.around === 'unknown') return null;
  const now = LIGHT[lightAt(s.cursor, s.pin.lat, s.pin.lon, s.around)];
  return { value: total.best, unit: best(s.around) === 'sun' ? 'h sun' : 'h part shade', chip: { text: LIGHT_NAME[now], color: LIGHT_COLOR[now] } };
}

function lightFacts(s: SunState): Fact[] {
  const total = dayOfLight(s);
  return [{ label: s.around && s.around !== 'unknown' && s.around.forest ? 'Full shade' : 'Shade', value: total ? `${total.shade} h` : '–' }, { label: 'Dark', value: total ? `${total.dark} h` : '–' }];
}

/** Each bar filled by the sun and the shade in it; the dark leaves it empty. */
function lightBars(s: SunState, start: Date, end: Date, binHours: number): Bars {
  const { pin, around } = s;
  if (!pin || !around || around === 'unknown') {
    return { bins: [], min: 0, max: 1, caption: !pin ? '' : around ? 'The mountains around the pin could not be read' : 'Working out what shades the pin…' };
  }
  const main = best(around), sunny = UV_STOPS[2]!.color;
  // Partial shade is the sun's colour, thinned.
  const colour = main === 'sun' ? sunny : `${sunny}99`, grey = shade(0);
  const bins = timeBins([], start, end, binHours).map((b) => {
    const h = lightHours(b.start, b.end, pin.lat, pin.lon, around, 10);
    const lit = h[main], light = lit + h.shade;
    return {
      start: b.start, end: b.end, lo: 0, hi: light / binHours, label: lit > 0 ? formatHalfHours(lit) : '', colorLo: grey, colorHi: colour,
      parts: [{ color: colour, size: lit }, { color: grey, size: h.shade }],
    };
  });
  return {
    bins, min: 0, max: 1, key: [{ color: colour, text: main === 'sun' ? 'Sun' : 'Partial shade' }, { color: grey, text: main === 'sun' ? 'Shade' : 'Full shade' }],
    caption: `Each bar: ${binHours} h, if the sky is clear`,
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
  cards.push({ kind: 'views', label: 'What the card shows', key: 'view', value: lightView(ctx.settings) ? 'light' : 'uv', options: [{ value: 'uv', label: 'UV' }, { value: 'light', label: 'Sun or shade' }] });
  // Round 5 (Kaden, Dec 15 2026): the sum under the bars, then the sun and moon in the sky.
  if (!lightView(ctx.settings)) {
    if (fix) cards.push(sumCard(s, i, clear));
    else if (v === null && !isDark(t, p.lat, p.lon)) cards.push({ kind: 'status', icon: 'info', text: s.problem ?? (ser ? `No UV value for ${formatCursorTime(t)}` : 'Loading the UV at the pin…') });
  }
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

export const SETTINGS_NOTE = 'The UV index is NOAA’s GFS model (13 km, hourly to 5 days, then every 3 hours), through Open-Meteo: with the forecast clouds, or what a clear sky would give. It is the only model in the app’s set that forecasts UV. The model gives it at its own smoothed ground; Corrected UV adds about 10% per 1,000 m above that ground, from the terrain, and up to 25% when the land around is under snow (above the local snow line from HRDPS’s snow depth, then GFS’s after two days). Colours follow the international UV index scale (Low, Moderate, High, Very high, Extreme). Sunrise, sunset, the moon and its phase, and their directions around the pin (dashed: rise and set; solid with a dot: where it is at the time shown), are worked out on the phone for any place and day, with or without signal. Sun or shade counts the hours of the day the pin is in the sun, in partial shade (forest) and in full shade (behind a mountain or a building), as if the sky were clear. The UV needs a connection.';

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
  hours: (settings) => hours(settings),
  hero: (_pin, _i, settings) => hero(settings),
  facts: (_pin, _i, _start, _end, settings) => facts(settings),
  binOptions: [1, 3, 6],
  details,
  inView: (view) => inView(view.nameAt),
  footer: (ctx) => footer(ctx.now),
  settings: SETTINGS,
  settingsNote: SETTINGS_NOTE,
};
