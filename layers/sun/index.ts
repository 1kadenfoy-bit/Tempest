// The Sun layer: the UV index at the ground for the hour under the cursor
// (with the forecast clouds, or for a clear sky), and the sun and moon at the
// pin: sunrise and sunset, first and last light, the moon's rise, set and
// phase. Fills the template's slots from what the app holds (core/sun/state)
// and from the astronomy worked out on the phone (core/sun/astro); never sees
// a provider. No v8 design exists: every slot is the plainest version built
// from the shell's existing parts.
import { moonDay, moonPhase, sunAltitude, sunDay, SUN_HORIZON } from '../../core/sun/astro';
import { UV_STOPS, uvCategory, uvPosition } from '../../core/sun/uv';
import { pinBreakdown, snowOn, sunState, uvIndexAt, uvShown, uvValue, type PinSnow, type SunState } from '../../core/sun/state';
import { HEIGHT_PER_KM, SNOW_FULL } from '../../core/sun/correction';
import { dayStart } from '../../core/time/window';
import { formatClock, formatCursorTime, formatElevation, formatElevationGap, formatFactor, formatHoursMinutes, formatTimeRange, formatUvIndex } from '../../core/units/format';
import { formatRunAge } from '../../core/time/run-age';
import type { Card, DetailContext, LayerSlots, Readout, Setting, Stat, WindowSummary } from '../contract';
import { uvColor, uvGradient } from './fill';

export { uvRenderStyle, uvDrawField } from './fill';

export const id = 'sun';
export const title = 'Sun';

export const SETTINGS: Setting[] = [
  // Kaden, Dec 13, 2026: the map shows the model's UV or the corrected one (height and snow).
  {
    key: 'uv', title: 'MAP SHOWS', kind: 'segmented', default: 'corrected',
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
const skyWords = (clear: boolean) => (clear ? 'for a clear sky' : 'with the forecast clouds');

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
    t.style.left = `${uvPosition(v) * 100}%`;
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
    ctx.font = '400 12px Inter, system-ui, sans-serif';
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
  ctx.font = '400 11px Inter, system-ui, sans-serif';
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

const clock = (d: Date | null, none: string) => (d ? formatClock(d) : none);

function sunStats(day: ReturnType<typeof dayAt>): Stat[] {
  const { sun } = day;
  const none = sun.allDay === 'up' ? 'Up all day' : sun.allDay === 'down' ? 'Not today' : '–';
  return [
    { label: 'Sunrise', value: clock(sun.rise, none), sub: sun.firstLight ? `first light ${formatClock(sun.firstLight)}` : undefined },
    { label: 'Sunset', value: clock(sun.set, none), sub: sun.lastLight ? `last light ${formatClock(sun.lastLight)}` : undefined },
    { label: 'Daylight', value: formatHoursMinutes(sun.daylightHours), sub: `sun at most ${Math.max(0, Math.round(sun.noonAltitude))}° up, ${formatClock(sun.noon)}` },
  ];
}

function moonStats(day: ReturnType<typeof dayAt>, t: Date): Stat[] {
  const { moon } = day;
  const none = moon.allDay === 'up' ? 'Up all day' : moon.allDay === 'down' ? 'Not today' : 'Not today';
  const ph = moonPhase(t);
  return [
    { label: 'Moonrise', value: clock(moon.rise, none) },
    { label: 'Moonset', value: clock(moon.set, none) },
    { label: 'Moon', value: `${Math.round(ph.lit * 100)}%`, unit: 'lit', sub: ph.name },
  ];
}

/** The snow around the pin, as a sentence's end. */
function snowWords(sn: PinSnow | null): string {
  if (!sn) return 'loading the snow around the pin';
  if (sn.line === null || sn.share === null) return 'no snow data around the pin';
  const by = sn.model ? ` (${sn.model})` : '';
  if (sn.line === -Infinity) return `snow down to the lowest ground around${by}`;
  if (sn.line === Infinity) return `no snow on the ground around${by}`;
  return `the snow line is about ${formatElevation(sn.line)}${by}, and ${Math.round(sn.share * 100)}% of the ground within 10 km is above it`;
}

/** The pin's corrected UV, one factor at a time (Kaden, Dec 13, 2026). */
function breakdownCard(s: SunState, i: number, clear: boolean, t: Date): Card | null {
  const b = pinBreakdown(s, i, clear);
  if (!b) return null;
  const a = s.adjust;
  const sn = snowOn(s, t);
  const short = s.source?.short ?? 'GFS';
  const heightLine = a && a.elevation !== null && a.ground !== null && b.gap !== null
    ? `Height: the pin is at ${formatElevation(a.elevation)}, ${formatElevationGap(b.gap)} from ${short}’s smoothed ground (${formatElevation(a.ground)}); UV changes about ${Math.round(HEIGHT_PER_KM * 100)}% per 1,000 m.`
    : 'Height: loading the ground around the pin.';
  const snowLine = `Snow: ${snowWords(sn)}; up to +${Math.round(SNOW_FULL * 100)}% when all of it is white.`;
  return {
    kind: 'stats', title: 'PREDICTED UV', meta: formatCursorTime(t),
    stats: [
      { label: 'Model', value: formatUvIndex(b.model), sub: `${short}, ${clear ? 'clear sky' : 'with clouds'}` },
      { label: 'Height', value: formatFactor(b.height), sub: b.gap === null ? '…' : formatElevationGap(b.gap) },
      { label: 'Snow', value: formatFactor(b.snowF), sub: b.snow === null ? (sn ? 'no data' : '…') : `${Math.round(b.snow * 100)}% white` },
      { label: 'Predicted', value: formatUvIndex(b.total), sub: uvCategory(b.total).name },
    ],
    note: `${heightLine} ${snowLine} Not counted: trees hiding the snow, old snow reflecting less, ridges shading the sun.`,
  };
}

export function details(ctx: DetailContext): Card[] {
  const s = sunState();
  const t = ctx.cursor;
  const p = pinAt(s);
  const clear = clearOn(ctx.settings);
  const fix = correctedOn(ctx.settings);
  const cards: Card[] = [];
  if (!p) return [{ kind: 'status', icon: 'info', text: 'Place a pin to see the sun and the moon there' }];
  const day = dayAt(t, p.lat, p.lon);
  const ser = s.series;
  const i = uvIndexAt(ser, t);
  const v = uvShown(s, i, clear, fix);
  const other = uvShown(s, i, clear, !fix);
  const runText = s.run ? `the ${String(s.run.getUTCHours()).padStart(2, '0')}Z run of ${s.source?.short ?? 'GFS'}` : (s.source?.short ?? 'GFS');
  if (isDark(t, p.lat, p.lon)) {
    cards.push({ kind: 'headline', value: 'Sun down', sentence: `No UV at the pin at ${formatCursorTime(t)}. ${day.sun.rise && day.sun.rise > t ? `The sun rises at ${formatClock(day.sun.rise)}.` : 'Sunrise and sunset are below.'}` });
  } else if (v !== null) {
    const cat = uvCategory(v);
    cards.push({
      kind: 'headline', value: `UV ${formatUvIndex(v)} · ${cat.name}`,
      sentence: `${fix ? 'Predicted' : 'The model’s'} UV index at the pin ${skyWords(clear)}, ${formatCursorTime(t)}${other !== null ? ` (${fix ? 'the model gives' : 'corrected for height and snow'}: ${formatUvIndex(other)})` : ''}, from ${runText} (${s.source?.gridKm ?? 13} km cells). ${cat.advice}.`,
    });
    const card = breakdownCard(s, i, clear, t);
    if (card) cards.push(card);
  } else {
    cards.push({ kind: 'status', icon: 'info', text: s.problem ?? (ser ? `No UV value for ${formatCursorTime(t)}` : 'Loading the UV at the pin…') });
  }
  cards.push({ kind: 'stats', title: 'SUN', meta: formatCursorTime(day.start).split(' ')[0], stats: sunStats(day), note: 'For a flat horizon. In a valley the sun shows later and leaves earlier behind the ridges.' });
  cards.push({ kind: 'stats', title: 'MOON', meta: formatCursorTime(day.start).split(' ')[0], stats: moonStats(day, t) });
  if (ser) {
    const at = (k: number, c = clear) => uvShown(s, k, c, fix);
    const inWin = ser.times.flatMap((x, k) => (x >= ctx.start && x <= ctx.end && at(k) !== null ? [k] : []));
    if (inWin.length) {
      const peak = inWin.reduce((a, b) => (at(b)! > at(a)! ? b : a));
      const pv = at(peak)!;
      const o = at(i, !clear);
      cards.push({
        kind: 'stats', title: fix ? 'PREDICTED UV AT THE PIN' : 'MODEL UV AT THE PIN', meta: formatTimeRange(ser.times[inWin[0]!]!, ser.times[inWin[inWin.length - 1]!]!),
        stats: [
          { label: 'Now', value: v === null ? '–' : formatUvIndex(v), sub: formatCursorTime(t) },
          { label: 'Peak', value: formatUvIndex(pv), sub: `${uvCategory(pv).name}, ${formatCursorTime(ser.times[peak]!)}` },
          { label: clear ? 'With clouds' : 'Clear sky', value: o === null ? '–' : formatUvIndex(o), sub: 'now' },
        ],
      });
    }
    const rows = ser.times.flatMap((x, k) => (x >= ctx.start && x <= ctx.end && !isDark(x, p.lat, p.lon)
      ? [[formatCursorTime(x), fmt(uvShown(s, k, false, true)), fmt(uvValue(ser, k)), fmt(uvValue(ser, k, true))]] : []));
    if (rows.length) cards.push({ kind: 'expandable', title: 'Hour by hour', caption: `UV index at the pin, daylight hours, from ${runText}: corrected for height and snow, and the model’s own with clouds and for a clear sky`, header: ['Hour', 'Corrected', 'Model', 'Clear sky'], rows });
  }
  return cards;
}

const fmt = (v: number | null) => (v === null ? '–' : formatUvIndex(v));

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
  if (s.source) lines.push(`UV: ${s.source.label} · ${s.source.gridKm} km cells${s.run ? ` · ${formatRunAge(s.run, now)}` : ''}`);
  lines.push('Sun and moon: worked out on the phone, for a flat horizon');
  return lines;
}

export const SETTINGS_NOTE = 'The UV index is NOAA’s GFS model (13 km, hourly to 5 days, then every 3 hours), through Open-Meteo: with the forecast clouds, or what a clear sky would give. It is the only model in the app’s set that forecasts UV. The model gives it at its own smoothed ground; Corrected UV adds about 10% per 1,000 m above that ground, from the terrain, and up to 25% when the land around is under snow (above the local snow line from HRDPS’s snow depth, then GFS’s after two days). Colours follow the international UV index scale (Low, Moderate, High, Very high, Extreme). Sunrise, sunset, the moon and its phase, and their directions around the pin (dashed: rise and set; solid with a dot: where it is at the time shown), are worked out on the phone for any place and day, with or without signal. The UV needs a connection.';

export const sun: LayerSlots = {
  id,
  ownData: true,
  title,
  swatches: [uvGradient()],
  pinNeeds: [],
  saveNeeds: [],
  chartLabel: 'UV index at the pin across the window: hourly bars with the forecast clouds, in the map’s colours, and a line for a clear sky. Drag to move through time.',
  legend,
  readout: (_pin, _i, settings) => readout(settings),
  summary: (_pin, start, _cursor, end, settings) => summary(start, end, settings),
  drawChart: (ctx, w, h, _pin, start, end) => drawChart(ctx, w, h, start, end),
  details,
  inView: (view) => inView(view.nameAt),
  footer: (ctx) => footer(ctx.now),
  settings: SETTINGS,
  settingsNote: SETTINGS_NOTE,
};
