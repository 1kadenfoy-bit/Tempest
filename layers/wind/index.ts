// The wind layer (v8 23-Wind to 27-WindSettings): speed or gusts at the
// terrain, from the model's 10 m wind and its pressure levels, with animated
// flow on top. Fills the template's slots; asks for data by variable name only.
import tokens from '../../design/tokens.json';
import { rampColor } from '../../core/color/ramp';
import { compass, terrainWind, windProfileAt } from '../../core/wind/wind';
import { formatBearing, formatCursorTime, formatHourOfDay, formatSpan, formatSpeed, unitLabel } from '../../core/units/format';
import { PROFILE_LEVELS, PROFILE_VARIABLES, WIND_LEVEL_VARIABLES, WIND_SURFACE_VARIABLES, type PointSeries, type VariableName } from '../../core/vocabulary';
import type { Bars, Fact, Hero, LayerSlots, PinData, WindowSummary } from '../contract';
import { timeBins } from '../../core/time/bins';
import { windDetails, windInView, settings, settingsNote, type PinWind } from './details';
import { WIND_RANGE, windGradient, windRamp } from './fill';
import { stepAt, windAt, type RouteInUse } from '../../core/routes/weather';
import { ALONG_BIN_M, spread, stretches } from '../../core/routes/along';
import type { AlongChart } from '../contract';
import { method, sources } from './method';

export { windRenderStyle } from './fill';

/**
 * Everything the wind needs: the profile (level heights; temperature comes
 * with it, as every layer's nodes share one profile), level winds, and the
 * 10 m wind and gust.
 */
export const WIND_NEEDS: VariableName[] = [...PROFILE_VARIABLES, ...WIND_LEVEL_VARIABLES, ...WIND_SURFACE_VARIABLES];

/** The model's ground under the pin at step i: the segment's model, else the pin's own height (10 m wind). */
export function groundAt(pin: PinData, i: number): number {
  const s = pin.series!;
  const t = s.times[i]!;
  const seg = s.segments?.find((x) => t >= x.from && t <= x.to);
  const g = pin.ground?.[seg?.model ?? ''] ?? pin.ground?.[s.label.model];
  return g ?? Math.max(0, pin.elevation ?? 0);
}

const memo = new WeakMap<PointSeries, Map<string, PinWind>>();
export function pinWind(pin: PinData): PinWind | null {
  const s = pin.series;
  if (!s || pin.elevation === null) return null;
  const z = Math.max(0, pin.elevation);
  const key = `${z}|${JSON.stringify(pin.ground ?? {})}`;
  let byKey = memo.get(s);
  if (!byKey) { byKey = new Map(); memo.set(s, byKey); }
  const hit = byKey.get(key);
  if (hit) return hit;
  const speed: number[] = [], gust: number[] = [], dir: number[] = [];
  s.times.forEach((_, i) => {
    // A model without height data (ECMWF IFS, picked by hand; Dec 5): its own 10 m wind and gust, with no terrain detail.
    if (s.values.geopotential_height_850hPa === undefined) {
      const sp = s.values.wind_speed_10m?.[i] ?? NaN;
      speed.push(sp); gust.push(s.values.wind_gusts_10m?.[i] ?? sp); dir.push(s.values.wind_direction_10m?.[i] ?? NaN);
      return;
    }
    const p = windProfileAt(s.values, i, PROFILE_LEVELS);
    if (!p) { speed.push(NaN); gust.push(NaN); dir.push(NaN); return; }
    const w = terrainWind(p, z, groundAt(pin, i));
    speed.push(w.speed); gust.push(w.gust); dir.push(w.dir);
  });
  const v = { times: s.times, speed, gust, dir };
  byKey.set(key, v);
  return v;
}

function summary(pin: PinData, start: Date, _cursor: Date, end: Date): WindowSummary {
  const v = pinWind(pin);
  if (!v) return { kind: 'whole', lines: ['…'], label: '' };
  const idx = v.times.flatMap((t, i) => (t >= start && t <= end && Number.isFinite(v.gust[i]) ? [i] : []));
  if (!idx.length) return { kind: 'whole', lines: ['–'], label: 'Outside the model’s hours' };
  const peak = idx.reduce((a, b) => (v.gust[b]! > v.gust[a]! ? b : a));
  return {
    kind: 'whole',
    lines: [`Gusts to ${formatSpeed(v.gust[peak]!)}`],
    label: formatCursorTime(v.times[peak]!),
  };
}

/** A colour token as the page has it (the theme in use), or the token's dark value where the page has none. */
function cssVar(ctx: CanvasRenderingContext2D, name: '--ink' | '--ink-2', fallback: string = tokens.color[name.slice(2) as 'ink' | 'ink-2'].dark): string {
  return getComputedStyle(ctx.canvas).getPropertyValue(name).trim() || fallback;
}

/**
 * Hourly speed bars coloured by speed, a white tick above each at that hour's
 * strongest gust, and arrows along the top every 3 hours pointing where the
 * wind blows. One scale for bars and ticks, from 0 to the window's top gust.
 */
function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, pin: PinData, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const v = pinWind(pin);
  if (!v) return;
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const barW = (3_600_000 / span) * w;
  const gap = barW > 4 ? 1 : 0;
  const arrowRow = 18;
  const top = arrowRow + 4;
  const idx = v.times.flatMap((t, i) => (x(t.getTime()) >= -barW && x(t.getTime()) <= w + barW && Number.isFinite(v.speed[i]) ? [i] : []));
  if (!idx.length) {
    ctx.fillStyle = cssVar(ctx, '--ink-2');
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No forecast for these hours yet', w / 4, h / 2);
    return;
  }
  const max = Math.max(40, ...idx.map((i) => (Number.isFinite(v.gust[i]) ? v.gust[i]! : v.speed[i]!))) * 1.05;
  const y = (s: number) => h - (Math.min(s, max) / max) * (h - top);
  const ramp = windRamp();
  const ink = cssVar(ctx, '--ink');
  for (const i of idx) {
    const right = x(v.times[i]!.getTime() + 1_800_000);
    const left = right - barW;
    const [r, g, b] = rampColor(ramp, v.speed[i]!);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    const by = y(v.speed[i]!);
    ctx.fillRect(left + gap / 2, by, Math.max(1, barW - gap), h - by);
    if (Number.isFinite(v.gust[i])) {
      ctx.fillStyle = ink;
      ctx.fillRect(left + gap / 2, Math.round(y(v.gust[i]!)) - 1, Math.max(1, barW - gap), 2);
    }
  }
  // Direction arrows, pointing downwind, spaced by the room there is: every
  // 3, 6, 12 or 24 hours, whichever first leaves 40 px between them, on round
  // local hours (midnight, 6 AM, noon, 6 PM). Calm hours show a small dot instead.
  const pxPerHour = (3_600_000 / span) * w;
  const every = [3, 6, 12, 24].find((hh) => hh * pxPerHour >= 40) ?? 24;
  ctx.strokeStyle = ctx.fillStyle = cssVar(ctx, '--ink-2');
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  const cy = arrowRow / 2;
  for (const i of idx) {
    if (v.times[i]!.getUTCMinutes() !== 0 || !Number.isFinite(v.dir[i])) continue;
    if (formatHourOfDay(v.times[i]!) % every !== 0) continue;
    const cx = x(v.times[i]!.getTime());
    if (cx < 8 || cx > w - 8) continue;
    if (v.speed[i]! < 3) { ctx.beginPath(); ctx.arc(cx, cy, 1.8, 0, Math.PI * 2); ctx.fill(); continue; }
    const a = ((v.dir[i]! + 180) * Math.PI) / 180;
    const dx = Math.sin(a), dy = -Math.cos(a);
    const L = 6.5;
    const hx = cx + dx * L, hy = cy + dy * L;
    ctx.beginPath();
    ctx.moveTo(cx - dx * L, cy - dy * L);
    ctx.lineTo(hx - dx * 3, hy - dy * 3);
    ctx.stroke();
    // A filled head reads better than two thin strokes at this size.
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx - dx * 5 + dy * 3.4, hy - dy * 5 - dx * 3.4);
    ctx.lineTo(hx - dx * 5 - dy * 3.4, hy - dy * 5 + dx * 3.4);
    ctx.closePath();
    ctx.fill();
  }
}

const color = (s: number) => { const [r, g, b] = rampColor(windRamp(), s); return `rgb(${r},${g},${b})`; };

/**
 * The card's bars (Round 5): bottom = the lull (weakest hour), top = the
 * strongest gust, a white tick and the number for the average speed, and an
 * arrow over each bar pointing where it blows.
 */
function bars(pin: PinData, start: Date, end: Date, binHours: number): Bars | null {
  const v = pinWind(pin);
  if (!v) return null;
  const arrows: number[] = [];
  const bins = timeBins(v.times, start, end, binHours).flatMap((b) => {
    const k = b.idx.filter((i) => Number.isFinite(v.speed[i]));
    if (!k.length) return [];
    const lo = Math.min(...k.map((i) => v.speed[i]!));
    const hi = Math.max(...k.map((i) => (Number.isFinite(v.gust[i]) ? v.gust[i]! : v.speed[i]!)));
    const avg = k.reduce((a, i) => a + v.speed[i]!, 0) / k.length;
    let u = 0, w = 0;
    for (const i of k) { const r = (v.dir[i]! * Math.PI) / 180; u += Math.sin(r) * v.speed[i]!; w += Math.cos(r) * v.speed[i]!; }
    arrows.push(avg < 3 || !Number.isFinite(u) ? NaN : ((Math.atan2(u, w) * 180) / Math.PI + 360) % 360);
    return [{ start: b.start, end: b.end, lo, hi, avg, label: formatSpeed(avg, false), colorLo: color(lo), colorHi: color(hi) }];
  });
  if (!bins.length) return null;
  return {
    bins, min: 0, max: Math.max(40, ...bins.map((b) => b.hi)) * 1.05, arrows,
    caption: `Each bar: ${formatSpan(binHours)}, lull to gust · tick = average · arrows = where it blows`,
  };
}

/** Arrows that point where the wind blows, for a direction it comes from. */

/** Beside the big number: the lulls around now, and where the wind comes from. */
function facts(pin: PinData, i: number): Fact[] {
  const v = pinWind(pin);
  if (!v || i < 0) return [];
  const near = [i - 1, i, i + 1].filter((k) => k >= 0 && Number.isFinite(v.speed[k]));
  const d = v.dir[i];
  return [
    { label: 'Lulls', value: near.length ? formatSpeed(Math.min(...near.map((k) => v.speed[k]!))) : '–' },
    { label: 'From', value: d !== undefined && Number.isFinite(d) ? compass(d) : '–', downwind: d !== undefined && Number.isFinite(d) ? d : undefined },
  ];
}

/** The card's big number: the speed, with the gust in the chip. */
function hero(pin: PinData, i: number): Hero | null {
  const v = pinWind(pin);
  const s = v?.speed[i];
  if (!v || s === undefined || !Number.isFinite(s)) return null;
  const g = v.gust[i]!;
  return { value: formatSpeed(s, false), unit: unitLabel('speed'), chip: Number.isFinite(g) ? { text: `Gust ${formatSpeed(g)}`, color: color(g) } : undefined };
}

function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-scale';
  const unit = doc.createElement('span');
  unit.className = 'legend-unit';
  unit.textContent = 'Wind';
  const scale = doc.createElement('span');
  scale.className = 'legend-track';
  const bar = doc.createElement('span');
  bar.className = 'legend-bar legend-bar-wide';
  bar.style.background = windGradient();
  const ticks = doc.createElement('span');
  ticks.className = 'legend-ticks';
  const [min, max] = WIND_RANGE;
  for (const v of [0, 10, 25, 40, 60]) {
    const t = doc.createElement('span');
    t.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`);
    t.textContent = v === 60 ? `${formatSpeed(v, false)}+ ${unitLabel('speed')}` : formatSpeed(v, false);
    ticks.append(t);
  }
  scale.append(bar, ticks);
  el.append(unit, scale);
  return el;
}

/** Along the route (Round 9): the wind at each point's height when the walker gets there. Drawn like the card's wind bars (Kaden, Dec 16 2026): lull to gust per stretch, average tick, no whisker, arrows downwind. */
function along(pin: PinData, route: RouteInUse): AlongChart | null {
  const s = pin.series;
  if (!s) return null;
  const bars = stretches(route).map((x) => {
    const w = x.points.map((p) => { const i = stepAt(s, p.t); return i < 0 ? null : windAt(s, i, p.e, groundAt(pin, i)); }).filter((v): v is NonNullable<typeof v> => v !== null);
    const sp = spread(w.map((v) => v.speed));
    const gust = Math.max(...w.map((v) => v.gust).filter(Number.isFinite));
    // The average direction, from the wind's parts.
    let u = 0, vv = 0;
    for (const v of w) { const a = (v.dir * Math.PI) / 180; u += Math.sin(a) * v.speed; vv += Math.cos(a) * v.speed; }
    const dir = (Math.atan2(u, vv) * 180) / Math.PI;
    const hi = Number.isFinite(gust) ? Math.max(gust, sp.hi) : sp.hi;
    return { from: x.from, to: x.to, lo: sp.lo, hi, avg: sp.avg, arrow: w.length ? (dir + 360) % 360 : undefined, label: Number.isFinite(sp.avg) ? formatSpeed(sp.avg, false) : '', colorLo: Number.isFinite(sp.lo) ? color(sp.lo) : '', colorHi: Number.isFinite(hi) ? color(hi) : '' };
  });
  const ok = bars.filter((b) => Number.isFinite(b.hi));
  if (!ok.length) return null;
  const lo = Math.min(...ok.map((b) => b.lo)), hi = Math.max(...ok.map((b) => b.hi));
  return {
    value: `${formatSpeed(lo, false)} to ${formatSpeed(hi)} · lull to gust`,
    bars, min: 0, max: Math.max(20, hi * 1.1),
    caption: `Each bar: ${ALONG_BIN_M} m of the route when you are there, lull to gust · tick = average · arrows = where it blows`,
  };
}

export const wind: LayerSlots = {
  method,
  methodSources: sources,
  id: 'wind',
  title: 'Wind',
  profile: true,
  swatches: [windGradient()],
  pinNeeds: WIND_NEEDS,
  saveNeeds: WIND_NEEDS,
  chartLabel: 'Wind at the pin across the window: hourly speed bars, gust ticks and direction arrows. Drag to move through time.',
  legend,
  scale: () => ({ bars: [windGradient()], low: formatSpeed(WIND_RANGE[0], false), high: `${formatSpeed(WIND_RANGE[1], false)}+ ${unitLabel('speed')}` }),
  readout(pin, i) {
    const v = pinWind(pin);
    if (!v) return { value: '…' };
    const s = v.speed[i];
    if (s === undefined || !Number.isFinite(s)) return { value: '–' };
    return { value: formatSpeed(s), note: `gusts ${formatSpeed(v.gust[i]!, false)} · ${formatBearing(compass(v.dir[i]!), v.dir[i]!)}`, color: color(s) };
  },
  tag: (speed) => ({ text: formatSpeed(speed), color: color(speed) }),
  summary,
  drawChart,
  details: (ctx) => windDetails(pinWind(ctx.pin), ctx, (i) => groundAt(ctx.pin, i)),
  along: (pin, route) => along(pin, route),
  bars,
  hero,
  facts,
  inView: (view) => windInView(view),
  footer: () => ['At the terrain, from 10 m wind and pressure levels'],
  // Read when the panel opens, so the labels follow the units setting.
  get settings() { return settings(); },
  get settingsNote() { return settingsNote(); },
};
