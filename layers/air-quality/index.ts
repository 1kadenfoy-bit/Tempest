// The Air quality layer: wildfire smoke (or all fine particles, PM2.5) near
// the ground for the hour under the cursor, the nearest station's Air Quality
// Health Index as ECCC issues it, and the fires of BC and the US as issued.
// Fills the template's slots from what the app holds (core/air/state); never
// sees a provider. No v8 design exists: every slot is the plainest version
// built from the shell's existing parts.
import { PM25_STOPS, aqhiShown, pm25Position } from '../../core/air/pm25';
import { airIndex, airState, airValue, aqhiForecastAt, aqiDayAt, type AirState } from '../../core/air/state';
import { fireTitle, firesNear } from '../../core/air/fires';
import { formatConcentration, formatCursorTime, formatDistance, formatTimeRange, formatWhen } from '../../core/units/format';
import { formatRunAge } from '../../core/time/run-age';
import type { Bars, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting, WindowSummary } from '../contract';
import { timeBins } from '../../core/time/bins';
import { airColor, airGradient } from './fill';
import type { RouteInUse } from '../../core/routes/weather';
import { spread, stretches } from '../../core/routes/along';
import type { AlongChart } from '../contract';
import { method, sources } from './method';

export { airRenderStyle, airDrawField } from './fill';

export const id = 'air-quality';
export const title = 'Air quality';
/** Fires this close to the pin are named in its details. */
const NEAR_KM = 50;

export const SETTINGS: Setting[] = [
  {
    key: 'shown', title: 'Map shows', kind: 'segmented', default: 'smoke',
    options: [{ value: 'smoke', label: 'Wildfire smoke' }, { value: 'all', label: 'All PM2.5' }],
  },
  { key: 'fires', title: 'Wildfires (BC and the US)', kind: 'toggle', default: true },
  { key: 'perimeters', title: 'Fire perimeters', kind: 'toggle', default: true },
];

/** What the numbers are, in words. */
const what = (s: AirState) => (s.source?.variable === 'pm2_5_smoke' ? 'smoke' : 'PM2.5');

export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-scale';
  el.setAttribute('aria-label', 'PM2.5 in micrograms per cubic metre, ECCC’s scale from 1 to 500');
  const unit = doc.createElement('span');
  unit.className = 'legend-unit';
  unit.textContent = `${airState().source?.variable === 'pm2_5' ? 'PM2.5' : 'Smoke'} µg/m³`;
  const scale = doc.createElement('span');
  scale.className = 'legend-track';
  const bar = doc.createElement('span');
  bar.className = 'legend-bar legend-bar-wide';
  bar.style.background = airGradient();
  const ticks = doc.createElement('span');
  ticks.className = 'legend-ticks';
  // The bar runs to ECCC's top step (500, where it saturates); the last label sits at 250.
  for (const v of [1, 30, 60, 250]) {
    const t = doc.createElement('span');
    t.style.setProperty('--at', `${pm25Position(v) * 100}%`);
    t.textContent = String(v);
    ticks.append(t);
  }
  scale.append(bar, ticks);
  el.append(unit, scale);
  return el;
}

export function readout(): Readout {
  const s = airState();
  if (!s.source) return { value: '…' };
  const i = airIndex(s.series, s.cursor);
  const v = airValue(s.series, i);
  if (v === null) return { value: s.problem ?? (s.series ? '–' : '…') };
  return { value: formatConcentration(v), note: `${what(s)} · ${s.source.short} ${s.source.gridKm} km`, color: v < PM25_STOPS[0]!.value ? undefined : airColor(v) };
}

export function summary(start: Date, end: Date): WindowSummary {
  const s = airState();
  const ser = s.series;
  if (!ser) return { kind: 'whole', lines: [s.problem ?? '…'], label: '' };
  const idx = ser.times.flatMap((t, i) => (t >= start && t <= end && airValue(ser, i) !== null ? [i] : []));
  if (!idx.length) return { kind: 'whole', lines: ['–'], label: 'Outside the source’s hours' };
  const peak = idx.reduce((a, b) => (airValue(ser, b)! > airValue(ser, a)! ? b : a));
  const low = idx.reduce((a, b) => (airValue(ser, b)! < airValue(ser, a)! ? b : a));
  const range = formatTimeRange(ser.times[idx[0]!]!, ser.times[idx[idx.length - 1]!]!);
  // Under ECCC's lowest step the map draws nothing: say so in words.
  if (airValue(ser, peak)! < PM25_STOPS[0]!.value) return { kind: 'whole', lines: [`No ${what(s)} above 1 µg/m³`], label: range };
  return {
    kind: 'whole',
    lines: [`${s.source?.variable === 'pm2_5_smoke' ? 'Smoke' : 'PM2.5'} up to ${formatConcentration(airValue(ser, peak)!)}`, `lowest ${formatConcentration(airValue(ser, low)!)}`],
    label: `Peak ${formatCursorTime(ser.times[peak]!)} · ${range}`,
  };
}

/** A colour for a value: the map's scale, or a quiet grey under ECCC's lowest step. */
const shade = (v: number) => (v < PM25_STOPS[0]!.value ? 'rgba(255,255,255,0.28)' : airColor(v));

/** The card's bars (Round 5): lowest to highest hour in each bar, the map's colours, the average written over it. */
export function bars(start: Date, end: Date, binHours: number): Bars | null {
  const ser = airState().series;
  if (!ser) return null;
  const bins = timeBins(ser.times, start, end, binHours).flatMap((b) => {
    const v = b.idx.map((i) => airValue(ser, i)).filter((x): x is number => x !== null);
    if (!v.length) return [];
    const lo = Math.min(...v), hi = Math.max(...v), avg = v.reduce((a, x) => a + x, 0) / v.length;
    // Under ECCC's lowest step the map draws nothing, and neither does the chart.
    if (hi < PM25_STOPS[0]!.value) return [{ start: b.start, end: b.end, lo: 0, hi: 0, label: '', colorLo: '', colorHi: '' }];
    return [{ start: b.start, end: b.end, lo, hi, avg, label: formatConcentration(avg, false), colorLo: shade(lo), colorHi: shade(hi) }];
  });
  if (!bins.length) return null;
  return {
    bins, min: 0, max: Math.max(35, ...bins.map((b) => b.hi)) * 1.08,
    caption: `Each bar: lowest to highest ${airState().source?.variable === 'pm2_5_smoke' ? 'smoke' : 'PM2.5'} in ${binHours} h · tick = average`,
  };
}

/** What a station measured, for the hour that is now; null for any other hour. */
const measuredNow = <T,>(o: T | null | undefined, t: Date | null, now: Date): T | null => (o && t && Math.abs(t.getTime() - now.getTime()) < 3_600_000 ? o : null);

/**
 * Beside the big number: the AQHI at the nearest station, measured for the hour
 * that is now and ECCC's forecast for the others (as issued), and the wildfires burning near the pin.
 */
export function facts(now: Date): Fact[] {
  const s = airState();
  const t = s.cursor;
  const a = s.aqhi;
  const at = a && a !== 'error' && a !== 'outside' ? measuredNow(a.observed, t, now) ?? aqhiForecastAt(a.forecast, t) : null;
  const sh = at ? aqhiShown(at.value) : null;
  let fires = '–';
  if (s.firesShown && s.firesFrom && s.fires && s.pin && t) {
    const n = firesNear(s.fires.list, s.pin, t, now, NEAR_KM).length;
    fires = n ? `${n} within ${formatDistance(NEAR_KM, undefined, true)}` : 'None nearby';
  }
  const us = usIndex(s, t, now);
  return [
    // The US has an index of its own, with its own scale and words.
    us ? { label: 'AQI', value: us.text } : { label: 'AQHI', value: sh ? `${sh.text} · ${sh.risk}` : '–' },
    { label: 'Wildfires', value: fires },
  ];
}

/** The card's big number: PM2.5 at the pin now, with what it is in the chip. */
export function hero(): Hero | null {
  const s = airState();
  if (!s.source) return null;
  const v = airValue(s.series, airIndex(s.series, s.cursor));
  if (v === null) return null;
  return { value: formatConcentration(v, false), unit: 'µg/m³', chip: { text: s.source.variable === 'pm2_5_smoke' ? 'Wildfire smoke' : 'All PM2.5', color: shade(v) } };
}

const css = (ctx: CanvasRenderingContext2D, name: string, fallback: string) => getComputedStyle(ctx.canvas).getPropertyValue(name).trim() || fallback;

/** Hourly bars at the pin, coloured by the map's scale; a dashed guide at 30 and 60 µg/m³ when the bars reach them. */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const s = airState();
  const ser = s.series;
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const barW = (3_600_000 / span) * w;
  const idx = ser ? ser.times.flatMap((t, i) => (x(t.getTime()) >= -barW && x(t.getTime()) <= w + barW && airValue(ser, i) !== null ? [i] : [])) : [];
  if (!ser || !idx.length) {
    ctx.fillStyle = css(ctx, '--ink-2', '#A9B1BA');
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(!s.source || !ser ? (s.problem ?? 'Loading air quality at the pin…') : 'No values for these hours', w / 4, h / 2);
    return;
  }
  const top = 14;
  const max = Math.max(35, ...idx.map((i) => airValue(ser, i)!)) * 1.08;
  const y = (v: number) => h - (Math.min(v, max) / max) * (h - top);
  const gap = barW > 4 ? 1 : 0;
  for (const i of idx) {
    const v = airValue(ser, i)!;
    const right = x(ser.times[i]!.getTime() + 1_800_000);
    const by = y(v);
    ctx.fillStyle = v < PM25_STOPS[0]!.value ? css(ctx, '--ink-3', '#8A939D') : airColor(v);
    ctx.fillRect(right - barW + gap / 2, Math.min(by, h - 1), Math.max(1, barW - gap), Math.max(1, h - by));
  }
  // Guides at ECCC's 30 and 60 µg/m³ steps, labelled, when the bars reach near them.
  ctx.strokeStyle = ctx.fillStyle = css(ctx, '--ink-2', '#A9B1BA');
  ctx.font = `500 11px ${getComputedStyle(ctx.canvas).fontFamily}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  let lastY = Infinity;
  for (const g of [30, 60, 100, 250]) {
    if (g > max) continue;
    const gy = Math.round(y(g)) + 0.5;
    // Labels need room: a guide too close to the one below is left out.
    if (lastY - gy < 16) continue;
    lastY = gy;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    ctx.fillText(String(g), w - 4, gy - 1);
  }
  ctx.setLineDash([]);
  if (Math.max(...idx.map((i) => airValue(ser, i)!)) < PM25_STOPS[0]!.value) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.fillText(`All under 1 µg/m³`, w / 4, h / 2);
  }
}

const POLLUTANT: Record<string, string> = { OZONE: 'ozone', 'PM2.5': 'PM2.5', PM10: 'PM10', NO2: 'nitrogen dioxide', CO: 'carbon monoxide' };
/** The US index for the hour shown, as issued: measured within the last hours, else the day's forecast. `text` is "72 · Moderate", "–" with neither; null outside the US. */
function usIndex(s: AirState, t: Date | null, now: Date): { text: string; note: string } | null {
  const a = s.aqi;
  if (a === 'outside' || (a === 'none' && s.aqhi !== 'outside')) return null;
  if (!t || !a || a === 'error' || a === 'none') return { text: '–', note: '' };
  const o = a.observed, day = aqiDayAt(a, t), of = (p: string) => (POLLUTANT[p] ? `${POLLUTANT[p]} · ` : '');
  if (o && Math.abs(t.getTime() - now.getTime()) < 3_600_000 && now.getTime() - o.time.getTime() < 4 * 3_600_000) {
    return { text: `${o.value} · ${o.category}`, note: `AirNow · ${of(o.pollutant)}measured ${formatWhen(o.time, now)} in ${a.area}` };
  }
  if (day) return { text: `${day.value === null ? '' : `${day.value} · `}${day.category}`, note: `AirNow · ${of(day.pollutant)}forecast for the day in ${a.area}${day.actionDay ? ' · an action day' : ''}` };
  return { text: '–', note: '' };
}

/** One card for the hour shown (Kaden, Dec 24 2026: "there is too many words in this card"): what a station measured now, else what is forecast. */
function aqhiCards(s: AirState, t: Date, now: Date): Card[] {
  const a = s.aqhi;
  const card = (text: string, note?: string): Card[] => [{ kind: 'status', icon: 'info', text, ...(note ? { note } : {}) }];
  const us = usIndex(s, t, now);
  if (us) {
    if (s.aqi === 'error') return card('No answer from the US air quality index');
    if (s.aqi === 'none') return card('No US air quality area within 100 km');
    if (!s.aqi) return card('Loading the air quality index…');
    return us.note ? card(`AQI ${us.text}`, us.note) : card(`No AQI for ${formatCursorTime(t)}`);
  }
  if (a === 'error') return card('No answer from ECCC’s air quality index');
  if (a === 'outside') return card('No air quality index here', 'It covers Canada and the US');
  if (!a) return card('Loading the air quality index…');
  const o = a.observed, f = a.forecast, at = aqhiForecastAt(f, t);
  const shown = (v: number) => { const sh = aqhiShown(v); return `AQHI ${sh.text} · ${sh.risk}`; };
  if (o && measuredNow(o, t, now)) {
    return card(shown(o.value), `ECCC · measured ${o.time ? formatWhen(o.time, now) : o.timeText}, ${formatDistance(o.km, undefined, true)} away`);
  }
  if (f && at) return card(shown(at.value), `ECCC · forecast issued ${formatWhen(f.published, now)}`);
  if (f) return card(`No AQHI forecast for ${formatCursorTime(t)}`);
  return card('No AQHI station within 100 km');
}

function fireCards(s: AirState, t: Date, now: Date): Card[] {
  if (!s.firesShown) return [];
  if (!s.firesFrom) return [{ kind: 'status', icon: 'info', text: 'No fire list here', note: 'It covers BC and the US' }];
  if (!s.fires) return [{ kind: 'status', icon: 'info', text: 'Loading the wildfires…' }];
  const at = s.pin;
  if (!at) return [];
  const near = firesNear(s.fires.list, at, t, now, NEAR_KM);
  const when = t.getTime() >= now.getTime() - 3_600_000 ? '' : ` on ${formatCursorTime(t).split(' ')[0]}`;
  const fetched = `${s.firesFrom.replace(/^t/, 'T')} · ${formatWhen(s.fires.fetchedAt, now)}${s.fires.kept ? ' (saved copy)' : ''}`;
  if (!near.length) return [{ kind: 'status', icon: 'calm', text: `No wildfires within ${formatDistance(NEAR_KM, undefined, true)}${when}`, note: fetched }];
  const n = near[0]!;
  return [{
    kind: 'status', icon: 'info',
    text: `${near.length} wildfire${near.length === 1 ? '' : 's'} within ${formatDistance(NEAR_KM, undefined, true)}${when}`,
    note: `Nearest: ${fireTitle(n.fire)}, ${formatDistance(n.km, undefined, true)} ${n.dir} · ${n.fire.status} · ${fetched}`,
  }];
}

export function details(ctx: DetailContext): Card[] {
  const s = airState();
  const t = ctx.cursor;
  const cards: Card[] = [];
  if (!s.source) return [{ kind: 'status', icon: 'info', text: 'Loading air quality…' }];
  const ser = s.series;
  const i = airIndex(ser, t);
  const v = airValue(ser, i);
  // Round 5 (Kaden, Dec 15 2026): the number and its bars are in the card above; the details keep what is issued.
  // The value, its model and run are in the card above and the footer.
  if (v === null) cards.push({ kind: 'status', icon: 'info', text: s.problem ?? (ser ? `No ${what(s)} value for ${formatCursorTime(t)}` : 'Loading the values at the pin…') });
  cards.push(...aqhiCards(s, t, ctx.now), ...fireCards(s, t, ctx.now));
  return cards;
}

/** In view: the highest value on screen, and where. */
export function inView(nameAt: (lon: number, lat: number) => string | null): string | null {
  const s = airState();
  if (!s.view.length) return null;
  const top = s.view.reduce((a, b) => (b.value > a.value ? b : a));
  if (top.value < PM25_STOPS[0]!.value) return `In view: no ${what(s)} above 1 µg/m³ at this hour`;
  const name = nameAt(top.lon, top.lat);
  return `In view: ${what(s)} up to ${formatConcentration(top.value)}${name ? ` near ${name}` : ''}`;
}

export function footer(now = new Date()): string[] {
  const s = airState();
  if (!s.source) return [];
  const lines = [`${s.source.label} · ${s.source.gridKm} km${s.run && s.source.id === 'eccc' ? ` · ${formatRunAge(s.run, now)}` : s.fetchedAt ? ` · fetched ${formatWhen(s.fetchedAt, now)}` : ''}`];
  lines.push(`${s.aqi === 'outside' ? 'AQHI from ECCC' : 'AQI from AirNow, preliminary'}${s.firesFrom ? `, fires from ${s.firesFrom}` : ''}`);
  return lines;
}

export function settingsNote(): string {
  return 'Smoke and fine particles are model forecasts on a grid: ECCC’s RAQDPS (10 km, 72 h ahead, with FireWork’s wildfire smoke), or CAMS global (about 40 km, all particles only) from the source button. Colours follow ECCC’s own PM2.5 scale, blended. The Air Quality Health Index (Canada), the Air Quality Index (US) and the fires are shown exactly as ECCC, AirNow, BC Wildfire Service and the US National Interagency Fire Center issue them: values, status words and dates are theirs; Tempest only chooses which fires were burning at the cursor’s time from their issued dates. Online only; the latest fires are kept on the phone.';
}

/**
 * Along the route (Round 9): the smoke forecast at the pin for the hour the
 * walker reaches each point (the forecast has no heights at a point, so the
 * pin's column stands for the whole route), low to high per stretch.
 */
function along(route: RouteInUse): AlongChart | null {
  const ser = airState().series;
  if (!ser) return null;
  const hour = (t: Date) => new Date(Math.floor(t.getTime() / 3_600_000) * 3_600_000);
  const all = stretches(route).map((x) => {
    const v = spread(x.points.map((p) => airValue(ser, airIndex(ser, hour(p.t))) ?? NaN));
    return { from: x.from, to: x.to, ...v, label: Number.isFinite(v.avg) ? formatConcentration(v.avg, false) : '', color: v.avg >= PM25_STOPS[0]!.value ? shade(v.avg) : undefined };
  });
  const bars = all.filter((b) => Number.isFinite(b.avg));
  if (!bars.length) return null;
  const lo = Math.min(...bars.map((b) => b.lo)), hi = Math.max(...bars.map((b) => b.hi));
  return {
    value: `${what(airState())} ${formatConcentration(lo, false)} to ${formatConcentration(hi)}`,
    bars,
    caption: 'The pin’s forecast at the hour you are there',
  };
}

export const airQuality: LayerSlots = {
  method,
  methodSources: sources,
  id,
  ownData: true,
  ownWater: true,
  ownHours: true,
  title,
  menu: { group: 'weather', place: 7 },
  swatches: [airGradient()],
  pinNeeds: [],
  // Online only: GeoMet asks not to be bulk-copied, and the fires are kept on the phone by themselves.
  saveNeeds: [],
  chartLabel: 'Smoke or fine particles at the pin across the window: hourly bars in the map’s colours. Drag to move through time.',
  legend,
  scale: () => ({ bars: [airGradient()], low: '1', high: '500 µg/m³' }),
  readout: () => readout(),
  summary: (_pin, start, _cursor, end) => summary(start, end),
  drawChart: (ctx, w, h, _pin, start, end) => drawChart(ctx, w, h, start, end),
  along: (_pin, route) => along(route),
  bars: (_pin, start, end, binHours) => bars(start, end, binHours),
  hero: () => hero(),
  facts: () => facts(new Date()),
  details,
  inView: (view) => inView(view.nameAt),
  footer: (ctx) => footer(ctx.now),
  settings: SETTINGS,
  get settingsNote() { return settingsNote(); },
};
