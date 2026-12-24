// The Radar layer: observed frames from the last 3 hours, drawn by their
// source in its own colours (an image layer). No v8 design yet, so every slot
// is the plainest version built from the shell's existing parts. The layer
// never sees the provider: the shell hands it the image's legend and, at the
// pin, what the cursor's frame shows there.
import { formatClock, formatCursorTime, formatMinutesAgo, formatRate, formatRateRange, formatSnowRate, formatSnowRateRange } from '../../core/units/format';
import type { Bars, Bin, Card, DetailContext, Fact, ImageLegend, LayerSlots, PinData, RadarPoint, Readout, Setting, WindowSummary } from '../contract';
import { PRECIP_TYPES, precipColour, precipGradient } from '../../core/precip/colours';
import { formatCmNumber, formatRateNumber } from '../../core/units/format';
import type { PrecipType } from '../../core/precip/type';
import { method, sources } from './method';

export type RadarShown = 'type' | 'rain' | 'snow';
export const DEFAULT_SHOWN: RadarShown = 'type';
const STEP_MIN = 6;

const shownOf = (set: Record<string, string | boolean>): RadarShown => (['type', 'rain', 'snow'].includes(String(set.shown)) ? set.shown as RadarShown : DEFAULT_SHOWN);

/** The bold value and its note for one frame at the pin. */
export function radarReadout(pin: PinData, now = new Date()): Readout {
  const r = pin.radar;
  const note = r?.time ? `radar · ${formatMinutesAgo(r.time, now)}` : undefined;
  if (r?.point === 'outside') return { value: 'Outside radar range' };
  if (!r || !r.frames.length) return { value: r?.point === 'offline' ? 'Radar needs a connection' : '…' };
  return { value: pointText(r.point), note };
}

export function pointText(p: RadarPoint | null | 'error' | 'offline' | 'outside'): string {
  if (p === null) return '…';
  if (p === 'outside') return 'Outside radar range';
  if (p === 'offline') return 'Radar needs a connection';
  if (p === 'error') return 'Radar not reachable';
  if (p.covered === false) return 'Outside radar range';
  if (!p.detected) return 'Nothing seen';
  if (p.kind) return p.kind;
  if (p.rate !== null && p.unit) return p.unit === 'cm/h' ? `${formatSnowRate(p.rate)} snow` : `${formatRate(p.rate)} rain`;
  return 'Precipitation seen';
}

const stops = (colors: string[], hard: boolean) =>
  hard
    ? colors.map((c, i) => `${c} ${Math.round((i / colors.length) * 100)}% ${Math.round(((i + 1) / colors.length) * 100)}%`).join(', ')
    : colors.map((c, i) => `${c} ${Math.round((i / (colors.length - 1)) * 100)}%`).join(', ');

/** The legend as the source draws it: its colours, its classes or its rate range. */
export function legendElement(doc: Document, legend: ImageLegend): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-image';
  if (legend.kind === 'classes') {
    for (const g of legend.groups) {
      const item = doc.createElement('span');
      item.className = 'legend-item';
      const name = doc.createElement('span');
      name.className = 'legend-name';
      name.textContent = g.label;
      const bar = doc.createElement('span');
      bar.className = 'legend-bar legend-bar-steps';
      bar.style.background = g.colors.length > 1 ? `linear-gradient(90deg, ${stops(g.colors, true)})` : g.colors[0]!;
      bar.style.width = `${8 * g.colors.length}px`;
      item.append(name, bar);
      el.append(item);
    }
    return el;
  }
  const bar = doc.createElement('span');
  bar.className = 'legend-bar legend-bar-grow';
  bar.style.background = `linear-gradient(90deg, ${stops(legend.colors, false)})`;
  const range = doc.createElement('span');
  range.className = 'legend-range';
  range.textContent = legend.unit === 'cm/h' ? formatSnowRateRange(legend.low, legend.high) : formatRateRange(legend.low, legend.high);
  el.append(bar, range);
  return el;
}

/** Ticks for the frames across the window; the cursor's frame is under the needle. */
export function drawFrames(ctx: CanvasRenderingContext2D, w: number, h: number, pin: PinData, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const frames = pin.radar?.frames ?? [];
  const css = getComputedStyle(ctx.canvas);
  const span = end.getTime() - start.getTime();
  ctx.fillStyle = css.getPropertyValue('--ink-3').trim();
  for (const f of frames) {
    const x = ((f.getTime() - start.getTime()) / span) * w;
    if (x < 0 || x > w) continue;
    ctx.fillRect(Math.round(x) - 1, h - 10, 2, 10);
  }
  if (!frames.length) {
    ctx.fillStyle = css.getPropertyValue('--ink-2').trim();
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pin.radar?.point === 'offline' ? 'Radar needs a connection' : pin.radar?.point === 'outside' ? 'No radar here: outside the radars’ area' : 'Finding the radar frames…', w / 4, h / 2);
  }
}

export function radarSummary(pin: PinData): WindowSummary {
  const f = pin.radar?.frames ?? [];
  if (!f.length) return { kind: 'whole', lines: ['Observed radar'], label: 'Online only' };
  return {
    kind: 'whole',
    lines: [`${f.length} frames · every ${STEP_MIN} min`],
    label: `Observed · ${formatCursorTime(f[0]!)} to ${formatCursorTime(f[f.length - 1]!)}`,
  };
}

/** Beside the big word: how old the frame shown is, and the frames kept. */
export function radarFacts(pin: PinData, now = new Date()): Fact[] {
  const r = pin.radar;
  if (!r?.frames.length) return [];
  const first = r.frames[0]!;
  return [
    { label: 'This frame', value: r.time ? formatMinutesAgo(r.time, now) : '–' },
    { label: 'Frames', value: `${r.frames.length} since ${formatClock(first)}` },
  ];
}

export function radarDetails(ctx: DetailContext): Card[] {
  const r = ctx.pin.radar;
  const point = r && typeof r.point === 'object' ? r.point : null;
  // Round 5 (Kaden, Dec 15 2026): what the frame shows and how old it is moved up beside the big word.
  const cards: Card[] = [];
  if (point?.covered === false) cards.push({ kind: 'status', icon: 'info', text: 'The pin is outside radar range', note: 'Grey areas on the map are beyond the radars’ reach: no radar there is not the same as dry.' });
  cards.push({
    kind: 'status', icon: 'info', text: 'Radar can miss mountain weather',
    note: 'Beams pass over deep valleys and are blocked by ridges, so “nothing seen” is not proof of dry weather, and low snow can be missed. The grey veil shows only where the radars’ range ends.',
  });
  return cards;
}

/** Rain, mixed or snow from ECCC's class words ("Light snow", "Freezing rain"), or from the product shown. */
export function typeOf(p: RadarPoint, shown: RadarShown): PrecipType {
  if (shown === 'snow') return 'snow';
  if (shown === 'rain') return 'rain';
  const k = (p.kind ?? '').toLowerCase();
  if (k.includes('snow')) return 'snow';
  if (k.includes('mix') || k.includes('freezing') || k.includes('pellet')) return 'mixed';
  return 'rain';
}

/**
 * One bar per radar frame (6 min), the frames chosen by themselves, no bar size picker (Kaden,
 * Dec 15 2026): the rate ECCC's rate pixel gives at the pin, coloured by type in the same smooth
 * colours as Precipitation. A frame not asked yet has no bar.
 */
export function radarBars(pin: PinData, start: Date, end: Date, shown: RadarShown): Bars | null {
  const series = pin.radar?.series ?? [];
  if (!series.length) return null;
  const step = STEP_MIN * 60_000;
  const snow = shown === 'snow';
  const bins: Bin[] = [];
  for (const { time, point } of series) {
    if (time.getTime() < start.getTime() || time.getTime() >= end.getTime()) continue;
    const b = { start: new Date(time.getTime() - step), end: time };
    const v = point && point !== 'error' && point.covered !== false && point.amount != null ? (point.detected ? point.amount : 0) : NaN;
    if (!Number.isFinite(v)) { bins.push({ ...b, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' }); continue; }
    const c = precipColour(typeOf(point as RadarPoint, shown), v);
    bins.push({ ...b, lo: 0, hi: v, label: v > 0 ? (snow ? formatCmNumber(v) : formatRateNumber(v)) : '', colorLo: c, colorHi: c });
  }
  if (!bins.length) return null;
  return {
    bins, min: 0, max: Math.max(1, ...bins.map((x) => (Number.isFinite(x.hi) ? x.hi : 0))) * 1.05,
    empty: 'Nothing seen through this window',
    caption: `Each bar: one radar frame (${STEP_MIN} min) · ${snow ? 'cm/h' : 'mm/h'} · colour = type`,
  };
}

/** The same rain, mixed and snow colours as Precipitation, smooth (Kaden, Dec 15 2026). */
export function radarLegend(doc: Document, shown: RadarShown): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend';
  for (const t of PRECIP_TYPES) {
    if (shown === 'rain' && t !== 'rain') continue;
    if (shown === 'snow' && t !== 'snow') continue;
    const item = doc.createElement('span');
    item.className = 'legend-item';
    item.innerHTML = `<span class="legend-name"></span><span class="legend-bar" style="background: ${precipGradient(t)}"></span>`;
    item.querySelector('.legend-name')!.textContent = t[0]!.toUpperCase() + t.slice(1);
    el.append(item);
  }
  const range = doc.createElement('span');
  range.className = 'legend-range';
  range.textContent = shown === 'snow' ? formatSnowRateRange(0.1, 6) : formatRateRange(0.1, 6);
  el.append(range);
  return el;
}

const settings: Setting[] = [
  { key: 'shown', title: 'Shown', kind: 'segmented', options: [{ value: 'type', label: 'Type' }, { value: 'rain', label: 'Rain rate' }, { value: 'snow', label: 'Snow rate' }], default: DEFAULT_SHOWN },
  { key: 'coverage', title: 'Grey out beyond radar range', kind: 'toggle', default: true },
];

/** The layer's slots. `legendFor` is the image's own legend for what is shown (from its source, through the shell). */
export function radarLayer(shownNow: () => RadarShown): LayerSlots {
  const swatches = PRECIP_TYPES.map(precipGradient);
  return {
    id: 'radar',
    title: 'Radar',
    method,
    methodSources: sources,
    swatches,
    pinNeeds: [],
    saveNeeds: [],
    chartLabel: 'Radar frames from the last 3 hours. Drag to move through them.',
    legend: (doc) => radarLegend(doc, shownNow()),
    scale: () => {
      const shown = shownNow();
      const [low, high] = (shown === 'snow' ? formatSnowRateRange(0.1, 6) : formatRateRange(0.1, 6)).split(' to ') as [string, string];
      return { bars: PRECIP_TYPES.filter((t) => shown === 'type' || t === shown).map(precipGradient), low, high };
    },
    bars: (pin, start, end) => radarBars(pin, start, end, shownNow()),
    readout: (pin) => radarReadout(pin),
    summary: (pin) => radarSummary(pin),
    drawChart: (ctx, w, h, pin, start, end) => drawFrames(ctx, w, h, pin, start, end),
    details: (ctx) => radarDetails(ctx),
    facts: (pin) => radarFacts(pin),
    inView: () => null,
    footer: () => ['ECCC radar composite · 1 km · every 6 min · in the same colours as Precipitation', 'Online only: its source does not allow saving'],
    settings,
    settingsNote: 'Types and rates are ECCC’s, from the radar echo, drawn in the same rain, mixed and snow colours as Precipitation. Type names rain, snow, mixed, freezing rain and hail; freezing rain shows as mixed.',
    frames: { windowHours: 3, loopHours: 1, stepMinutes: STEP_MIN },
  };
}

export { shownOf };
