// The precipitation layer: fills its template slots (needs, map fill, chart,
// window summary, legend, readout). Asks for data by variable name only.
import { rampColor } from '../../core/color/ramp';
import { precipTotals, type PrecipTotals } from '../../core/precip/totals';
import { PRECIP_CUTOFF, snowShare, typeFromShare, type PrecipType } from '../../core/precip/type';
import { formatCm, formatCmNumber, formatMm, formatMmNumber, formatRate, formatRateNumber, formatRateRange, formatSpan, unitLabel } from '../../core/units/format';
import { PROFILE_RH_VARIABLES, PROFILE_VARIABLES, type PointSeries, type VariableName } from '../../core/vocabulary';
import { ratioFor, shareAtHeight, type SnowRatio } from '../../core/precip/by-elevation';
import { snowLines } from '../../core/temperature/profile';
import { formatElevation } from '../../core/units/format';
import { precipDetails, precipFooter, precipInView, settings, settingsNote } from './details';
import type { Bars, ColourScale, Fact, Hero, LayerSlots, PinData } from '../contract';
import { timeBins } from '../../core/time/bins';
import { hoursKnown, hoursOfStep } from '../../core/time/window';
import { observedAt, withObserved, type Observed } from './observed';
import { precipColour, precipGradient, precipRamp, PRECIP_TYPES } from '../../core/precip/colours';
import { fallAt, stepsAround, type RouteInUse } from '../../core/routes/weather';
import { stretches } from '../../core/routes/along';
import type { AlongChart } from '../contract';
import { method, sources } from './method';

export { precipDrawField, precipRenderStyle } from './fill';

export const id = 'precipitation';
export const title = 'Precipitation';
export const needs: VariableName[] = ['precipitation', 'snowfall_water_equivalent'];

const series = (s: PointSeries) => ({ p: s.values.precipitation ?? [], w: s.values.snowfall_water_equivalent ?? [] });

/** Default snow ratio: Kuchera, the most accurate in the studies found (docs/06). */
export const DEFAULT_RATIO: SnowRatio = 'kuchera';
/** The snow ratio chosen in the layer's settings. */
const chosenRatio = (set: Record<string, string | boolean> | undefined): SnowRatio => (set?.ratio as SnowRatio | undefined) ?? DEFAULT_RATIO;
/** Snow depth per water depth where the column that Kuchera needs is missing. */
const PLAIN_RATIO = 10;

/**
 * Snow share at the pin for step i: the wet-bulb at the pin's height when
 * the profile is known (the map's rule, so pin and map agree), else the
 * model's own split.
 */
export function pinShare(s: PointSeries, i: number, ground: number): number {
  return shareAtHeight(s, i, ground) ?? snowShare(s.values.precipitation?.[i] ?? 0, s.values.snowfall_water_equivalent?.[i] ?? 0);
}

/** A rate of water (mm/h) that falls as snow, as the depth it lies at, with its unit: "8" and "cm/h". `ratio`: snow depth per water depth. */
const snowRate = (rate: number, ratio: number) => ({ value: formatCmNumber((rate * ratio) / 10), unit: `${unitLabel('snow')}/h` });

/**
 * How a rate of water (mm/h) reads with the part of it that is snow, in the
 * map's colour: "8 cm/h snow" (Kaden, Dec 24 2026: snow in cm/h, rain and mixed
 * in mm/h, as on the card), "2.4 mm/h rain", "2.4 mm/h mixed", or "Dry".
 */
export function rateTag(rate: number, share: number, ratio: number): { text: string; color?: string } {
  if (rate < PRECIP_CUTOFF) return { text: 'Dry' };
  const type = typeFromShare(share);
  const snow = snowRate(rate, ratio);
  return { text: `${type === 'snow' ? `${snow.value} ${snow.unit}` : formatRate(rate)} ${type}`, color: precipColour(type, rate) };
}

/** Readout's bold value for the step at index i: "8 cm/h snow", "2.4 mm/h rain", or "Dry". */
export function readoutValue(s: PointSeries | null, i: number, ground = 0, ratio: SnowRatio = DEFAULT_RATIO): string {
  if (!s) return '…';
  const { p } = series(s);
  const mm = p[i];
  if (mm === undefined || Number.isNaN(mm)) return '–';
  return rateTag(mm / hoursOfStep(s, i), pinShare(s, i, ground), ratioFor(ratio, s, i, ground) ?? PLAIN_RATIO).text;
}

/** What falls at the pin between two times, by the layer's own rules: what was observed where it covers the hours, then the forecast. */
export function fallsAtPin(pin: PinData, start: Date, end: Date, set: Record<string, string | boolean>): PrecipTotals {
  const s = withObserved(pin.series, pin.observed), ground = Math.max(0, pin.elevation ?? 0);
  if (!s) return { rainMm: 0, mixedMm: 0, snowCm: 0, snowMm: 0, wetHours: 0 };
  const { p, w } = series(s);
  return precipTotals(s.times, p, w, start, end, (i) => ratioFor(chosenRatio(set), s, i, ground) ?? PLAIN_RATIO, (i) => pinShare(s, i, ground));
}

/** Totals as rain and snow, one part each: ["4 mm rain", "12 cm snow"], or ["Dry"]. Mixed hours are split between them. */
export function totalsParts(s: PointSeries | null, start: Date, end: Date, ratio: SnowRatio = DEFAULT_RATIO, ground = 0): string[] {
  if (!s) return ['…'];
  const { p, w } = series(s);
  // The chosen snow ratio; Kuchera per hour from that hour's profile (10:1 where it is missing).
  const t = precipTotals(s.times, p, w, start, end, (i) => ratioFor(ratio, s, i, ground) ?? PLAIN_RATIO, (i) => pinShare(s, i, ground));
  const parts: string[] = [];
  if (t.rainMm >= 0.5) parts.push(`${formatMm(t.rainMm)} rain`);
  if (t.snowCm >= 0.5) parts.push(`${formatCm(t.snowCm)} snow`);
  return parts.length ? parts : ['Dry'];
}

/**
 * Window summary, split at the needle: what fell in the half before it and
 * what is due in the half after (Kaden's choice A, Nov 16). Parts stack one
 * per line, so mixed weather stays readable.
 */
export function windowSummary(s: PointSeries | null, start: Date, cursor: Date, end: Date, ratio: SnowRatio = DEFAULT_RATIO, ground = 0) {
  return { before: totalsParts(s, start, cursor, ratio, ground), after: totalsParts(s, cursor, end, ratio, ground) };
}

/**
 * Hourly bars across the window, coloured by type and rate. Bar height is
 * the hour's amount, saturating at the scale's top (6 mm). The shell draws the
 * needle and now line on top. Observed hours (grey) arrive with observed
 * data in M6.
 */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, s: PointSeries | null, start: Date, end: Date, ground = 0, observed?: Observed): void {
  ctx.clearRect(0, 0, w, h);
  if (!s) return;
  const { p } = series(s);
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const top = 4;
  // Observed totals: grey bars at their hourly rate, in place of the model's bars.
  const ink3 = getComputedStyle(ctx.canvas).getPropertyValue('--ink-3').trim();
  for (const o of observed ?? []) {
    const right = x(o.end.getTime());
    const left = x(o.end.getTime() - o.hours * 3_600_000);
    if (right < 0 || left > w) continue;
    const rate = o.mm / o.hours;
    if (rate < PRECIP_CUTOFF) continue;
    const bh = Math.max(2, Math.min(1, rate / 6) * (h - top));
    ctx.fillStyle = ink3;
    ctx.fillRect(left + 1, h - bh, Math.max(1, right - left - 2), bh);
  }
  s.times.forEach((time, i) => {
    const mm = p[i];
    const right = x(time.getTime());
    const hours = hoursOfStep(s, i), barW = (hours * 3_600_000 / span) * w, left = right - barW, gap = barW > 4 ? 1 : 0;
    if (right < 0 || left > w) return;
    if (observedAt(time, observed)) return;
    if (mm === undefined || !(mm / hours >= PRECIP_CUTOFF)) return;
    const rate = mm / hours;
    const bh = Math.max(2, Math.min(1, rate / 6) * (h - top));
    const kind: PrecipType = typeFromShare(pinShare(s, i, ground));
    const [r, g, b] = rampColor(precipRamp(kind), Math.max(rate, 0.5));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(left + gap / 2, h - bh, Math.max(1, barW - gap), bh);
  });
}

const rgb = precipColour;

/**
 * The card's bars (Round 5): what falls in each bar, as water, coloured by
 * the type that falls most and how hard. The number over a bar is the amount:
 * snow in cm, rain in mm.
 */
export function bars(pin: PinData, start: Date, end: Date, binHours: number, ratio: SnowRatio = DEFAULT_RATIO): Bars | null {
  const s = withObserved(pin.series, pin.observed);
  if (!s) return null;
  const ground = Math.max(0, pin.elevation ?? 0);
  const { p, w } = series(s);
  const bins = timeBins(s.times, start, end, binHours).map((b) => {
    const t = precipTotals(s.times, p, w, b.start, b.end, (i) => ratioFor(ratio, s, i, ground) ?? PLAIN_RATIO, (i) => pinShare(s, i, ground));
    const water = t.rainMm + t.snowMm;
    const kind: PrecipType = t.mixedMm > Math.max(t.rainMm - t.mixedMm, t.snowMm - t.mixedMm) ? 'mixed' : t.snowMm > t.rainMm ? 'snow' : 'rain';
    const c = rgb(kind, water / binHours);
    if (!b.idx.length) return { start: b.start, end: b.end, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
    const label = water < PRECIP_CUTOFF ? '' : kind === 'snow' ? formatCmNumber(t.snowCm) : formatMmNumber(water);
    return { start: b.start, end: b.end, lo: 0, hi: water < PRECIP_CUTOFF ? 0 : water, label, colorLo: c, colorHi: c };
  });
  if (!bins.length) return null;
  return {
    bins, min: 0, max: Math.max(binHours, ...bins.map((b) => b.hi).filter(Number.isFinite)) * 1.05,
    caption: `Each bar: what falls in ${formatSpan(binHours)} · snow ${unitLabel('snow')}, rain ${unitLabel('rain')} · colour = type`,
  };
}

/** Beside the big number: what falls in the next 24 hours, and the snow line now. */
export function facts(pin: PinData, i: number, ratio: SnowRatio = DEFAULT_RATIO): Fact[] {
  const s = withObserved(pin.series, pin.observed);
  if (!s || i < 0 || !s.times[i]) return [];
  const ground = Math.max(0, pin.elevation ?? 0);
  const { p, w } = series(s);
  const t0 = s.times[i]!;
  const t = precipTotals(s.times, p, w, t0, new Date(t0.getTime() + 24 * 3_600_000), (k) => ratioFor(ratio, s, k, ground) ?? PLAIN_RATIO, (k) => pinShare(s, k, ground));
  const parts = [t.snowCm >= 0.5 ? formatCm(t.snowCm) : '', t.rainMm >= PRECIP_CUTOFF ? formatMm(t.rainMm) : ''].filter(Boolean);
  const sl = pin.series ? snowLines(pin.series)[i] : null;
  const reach = hoursKnown(s.times, (k) => Number.isFinite(p[k]), t0.getTime());
  return [
    // Where the forecast ends sooner, the hours it has: never "Dry" for hours nobody forecast.
    { label: `Next ${reach || 24} h`, value: parts.length ? parts.join(' · ') : reach ? 'Dry' : '–' },
    { label: 'Snow line', value: sl !== undefined && sl !== null && Number.isFinite(sl) ? formatElevation(Math.max(0, Math.round(sl / 50) * 50)) : '–' },
  ];
}

/** The card's big number: the rate now, snow in cm/h, rain and mixed in mm/h, with the type in the chip. */
export function hero(pin: PinData, i: number, ratio: SnowRatio = DEFAULT_RATIO): Hero | null {
  const s = pin.series;
  const mm = s?.values.precipitation?.[i];
  if (!s || mm === undefined || !Number.isFinite(mm)) return null;
  const rate = mm / hoursOfStep(s, i);
  if (rate < PRECIP_CUTOFF) return { value: '0', unit: unitLabel('rate'), chip: { text: 'Dry', color: 'var(--ink-2)' } };
  const ground = Math.max(0, pin.elevation ?? 0);
  const kind = typeFromShare(pinShare(s, i, ground));
  const name = kind[0]!.toUpperCase() + kind.slice(1);
  if (kind === 'snow') {
    return { ...snowRate(rate, ratioFor(ratio, s, i, ground) ?? PLAIN_RATIO), chip: { text: name, color: rgb('snow', rate) } };
  }
  return { value: formatRateNumber(rate), unit: unitLabel('rate'), chip: { text: name, color: rgb(kind, rate) } };
}

/** Legend: the three colour families on one mm/h scale. */
export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend';
  for (const t of PRECIP_TYPES) {
    const item = doc.createElement('span');
    item.className = 'legend-item';
    item.innerHTML = `<span class="legend-name"></span><span class="legend-bar" style="background: ${precipGradient(t)}"></span>`;
    item.querySelector('.legend-name')!.textContent = t[0]!.toUpperCase() + t.slice(1);
    el.append(item);
  }
  const range = doc.createElement('span');
  range.className = 'legend-range';
  range.textContent = formatRateRange(PRECIP_CUTOFF, 6);
  el.append(range);
  return el;
}

/** The strip's three bars, and the rates at its ends. */
function rateScale(): ColourScale {
  const [low, high] = formatRateRange(PRECIP_CUTOFF, 6).split(' to ') as [string, string];
  return { bars: PRECIP_TYPES.map(precipGradient), low, high };
}

const gradient = precipGradient;

/** The layer's slots, as the shell asks for them (layers/contract.ts). */
/**
 * Along the route (Round 9): what falls at each point's height in the 3 hours
 * around when the walker is there, the most on each stretch; snow in cm, rain
 * and mixed in mm, coloured by type.
 */
function along(pin: PinData, route: RouteInUse): AlongChart | null {
  const s = pin.series;
  if (!s) return null;
  let snowFrom: number | null = null;
  const bars = stretches(route).map((x) => {
    let best = { amount: 0, mm: 0, type: 'rain' as PrecipType, label: '' };
    for (const p of x.points) {
      let snowCm = 0, rainMm = 0, mm = 0, share = 0, n = 0;
      for (const k of stepsAround(s, p.t, 3)) {
        const f = fallAt(s, k, p.e);
        if (!Number.isFinite(f.mm)) continue;
        snowCm += f.snowCm; rainMm += f.rainMm; mm += f.mm; share += f.share; n++;
      }
      const type = typeFromShare(n ? share / n : 0);
      const amount = type === 'snow' ? snowCm : mm;
      if (type === 'snow' && mm >= PRECIP_CUTOFF && (snowFrom === null || p.e < snowFrom)) snowFrom = p.e;
      if (amount > best.amount) best = { amount, mm, type, label: type === 'snow' ? formatCmNumber(snowCm) : formatMmNumber(rainMm + (type === 'mixed' ? snowCm / 10 : 0)) };
    }
    const c = best.mm >= PRECIP_CUTOFF ? rgb(best.type, best.mm / 3) : undefined;
    return { from: x.from, to: x.to, amount: c ? best.amount : 0, label: c ? best.label : '', color: c };
  });
  const top = Math.max(...bars.map((b) => b.amount));
  return {
    value: top <= 0 ? formatMm(0) : snowFrom !== null ? `snow above ${formatElevation(Math.round(snowFrom / 50) * 50)}` : 'rain',
    bars,
    caption: `What falls in the 3 h around you · snow ${unitLabel('snow')}, rain ${unitLabel('rain')}`,
  };
}

export const precipitation: LayerSlots = {
  method,
  methodSources: sources,
  id,
  stationReading: 'precip',
  title,
  swatches: PRECIP_TYPES.map(gradient),
  // The profile (with humidity) gives the snow line and freezing level in the details.
  pinNeeds: [...needs, ...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES],
  // The profile decides rain or snow at the pin's height, so a saved area
  // keeps it too: offline numbers must equal online ones.
  saveNeeds: [...needs, ...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES],
  chartLabel: 'Hourly precipitation across the window. Drag to move through time.',
  legend,
  scale: () => rateScale(),
  readout: (pin, i, set) => {
    const sl = pin.series && i >= 0 ? snowLines(pin.series)[i] : undefined;
    const s = pin.series, ground = Math.max(0, pin.elevation ?? 0);
    const mm = s && i >= 0 ? s.values.precipitation?.[i] : undefined;
    return {
      value: readoutValue(s, i, ground, chosenRatio(set)),
      extra: sl !== undefined && sl !== null ? `snow line ${formatElevation(Math.round(sl / 10) * 10)}` : undefined,
      color: s && mm !== undefined && Number.isFinite(mm) ? rateTag(mm / hoursOfStep(s, i), pinShare(s, i, ground), PLAIN_RATIO).color : undefined,
    };
  },
  // The second number is the snow part, in the same mm/h of water.
  tag: ({ value: rate, second: snow = 0, kuchera }, set) => {
    const ratio = chosenRatio(set);
    return rateTag(rate, rate > 0 ? snow / rate : 0, ratio === '7:1' ? 7 : ratio === '10:1' ? 10 : kuchera ?? PLAIN_RATIO);
  },
  // Totals use what was observed where it covers the hours.
  summary: (pin, start, cursor, end, set) => ({
    kind: 'split',
    ...windowSummary(withObserved(pin.series, pin.observed), start, cursor, end, chosenRatio(set), Math.max(0, pin.elevation ?? 0)),
    // Say when what fell is measured (analysis), not forecast.
    beforeNote: pin.observed?.some((o) => o.end > start && o.end.getTime() - o.hours * 3_600_000 < cursor.getTime()) ? 'observed' : undefined,
  }),
  drawChart: (ctx, w, h, pin, start, end) => drawChart(ctx, w, h, pin.series, start, end, Math.max(0, pin.elevation ?? 0), pin.observed),
  along: (pin, route) => along(pin, route),
  bars: (pin, start, end, binHours, set) => bars(pin, start, end, binHours, chosenRatio(set)),
  hero: (pin, i, set) => hero(pin, i, chosenRatio(set)),
  facts: (pin, i, _start, _end, set) => facts(pin, i, chosenRatio(set)),
  details: (ctx) => precipDetails(ctx),
  inView: (view) => precipInView(view),
  footer: (ctx) => precipFooter(ctx),
  // Read when the panel opens, so the labels follow the units setting.
  get settings() { return settings(); },
  get settingsNote() { return settingsNote(); },
};
