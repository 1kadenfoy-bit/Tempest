// Precipitation details (v8 15-PrecipUp, 16-PrecipScroll) and settings (17).
// Amounts and type come from the pin's model cell; the snow line and the
// freezing level from the same hour's profile (wet-bulb 1.0 °C and 0 °C).
import { rampColor } from '../../core/color/ramp';
import { ratioFor, shareAtHeight, totalAtHeight, type SnowRatio } from '../../core/precip/by-elevation';
import { PRECIP_CUTOFF, snowShare, typeFromShare, type PrecipType } from '../../core/precip/type';
import { timeBins } from '../../core/time/bins';
import { formatCmNumber, formatElevation, formatElevationNumber, formatMmNumber, formatRate, formatTempOneDecimal, unitLabel } from '../../core/units/format';
import { SNOW_WET_BULB } from '../../core/temperature/wet-bulb';
import type { BandsInfo, Card, DetailContext, Setting, ViewSample } from '../contract';
import { precipRamp } from './fill';
import { withObserved } from './observed';

const H = 3_600_000;

/** The settings, labelled in the units chosen in app settings (read when the panel opens). */
export const settings = (): Setting[] => [
  { key: 'type', title: 'Type shown', kind: 'segmented', options: [{ value: 'all', label: 'All' }, { value: 'rain', label: 'Rain only' }, { value: 'snow', label: 'Snow only' }], default: 'all' },
  // HRDPS has no snow ratio of its own; Open-Meteo converts at a fixed 7:1.
  { key: 'ratio', title: 'Snow ratio', kind: 'segmented', options: [{ value: '7:1', label: '7:1' }, { value: 'kuchera', label: 'Kuchera' }, { value: '10:1', label: '10:1' }], default: 'kuchera' },
  // HRDPS's files carry no snow line of its own, so there is no "Model" choice.
];
export const settingsNote = (): string => `Nothing is drawn under ${formatRate(PRECIP_CUTOFF)}. The snow line is where the wet-bulb temperature falls to ${formatTempOneDecimal(SNOW_WET_BULB)}.`;

const ratioSetting = (ctx: DetailContext) => (ctx.settings.ratio as SnowRatio | undefined) ?? 'kuchera';

/** Type at the pin for step k: wet-bulb at the pin's height (the map's rule), else the model's split. */
function typeAt(ctx: DetailContext, k: number) {
  const s = ctx.pin.series!;
  const p = s.values.precipitation?.[k] ?? NaN;
  if (!(p >= PRECIP_CUTOFF * s.stepHours)) return 'dry';
  const z = Math.max(0, ctx.pin.elevation ?? 0);
  return typeFromShare(shareAtHeight(s, k, z) ?? snowShare(p, s.values.snowfall_water_equivalent?.[k] ?? 0));
}

/** The step holding the present hour (amounts end at their valid time), whatever the cursor shows. */
export function presentIndex(s: { times: Date[] }, now: Date): number {
  const i = s.times.findIndex((t) => t.getTime() >= now.getTime());
  return i < 0 ? s.times.length - 1 : i;
}

/** The headline always describes the present (Kaden, Nov 16), not the cursor. */
/** How a height's share of a bar reads: snow in cm, rain in mm, mixed as mm of water (cm would overstate wet snow). */
function amountText(t: { rainMm: number; snowCm: number }, water: number): { text: string; kind: PrecipType | 'dry' } {
  const rain = t.rainMm >= 0.05, snow = t.snowCm >= 0.05;
  if (!rain && !snow) return { text: '', kind: 'dry' };
  if (snow && !rain) return { text: formatCmNumber(t.snowCm), kind: 'snow' };
  if (rain && !snow) return { text: formatMmNumber(t.rainMm), kind: 'rain' };
  return { text: formatMmNumber(water), kind: 'mixed' };
}

/** In place of the bars, for a model that publishes no temperatures by height (Dec 31, 2026: it showed three rows of 0 mm in the rain). */
const noHeightsCard = (models: string[]): Card => ({
  kind: 'status', icon: 'info', text: `No graphs by height from ${models.join(' and ')}`,
  note: 'It gives no temperatures by height, so rain or snow higher up or lower down is not known. Pick Auto or another model to see them.',
});
/** In place of the bars while none of the wet hours has its temperatures by height. */
const HEIGHTS_NOT_LOADED: Card = {
  kind: 'status', icon: 'info', text: 'Graphs by height not loaded yet',
  note: 'The temperatures by height have not come from the forecast service, so rain or snow at each height is not known yet.',
};

/**
 * Three heights over time (Kaden, Dec 15 2026): alpine, mid and base, each a
 * small bar chart in the same columns as the card's bars. The bars share one
 * scale (the model cell's water); each height colours its own bars by what
 * falls there and writes snow in cm, rain in mm. The total from now ends each row.
 */
function heightBars(ctx: DetailContext, bands: BandsInfo): Card | null {
  if (ctx.pin.noHeights?.length) return noHeightsCard(ctx.pin.noHeights);
  const s = withObserved(ctx.pin.series, ctx.pin.observed)!;
  const binHours = ctx.binHours ?? 3;
  const bins = timeBins(s.times, ctx.start, ctx.end, binHours);
  if (!bins.length) return null;
  const ratio = ratioSetting(ctx);
  const you = Math.max(0, ctx.pin.elevation ?? 0);
  const youBand = you < bands.valleyTop ? 'Base' : you >= bands.alpineBottom ? 'Alpine' : 'Mid';
  const heights: Record<string, number> = {
    Alpine: youBand === 'Alpine' ? you : bands.alpineBottom + 300,
    Mid: youBand === 'Mid' ? you : Math.round((bands.valleyTop + bands.alpineBottom) / 2),
    Base: youBand === 'Base' ? you : Math.round(bands.valleyTop / 2),
  };
  const water = bins.map((b) => b.idx.reduce((a, i) => a + Math.max(0, s.values.precipitation?.[i] ?? 0), 0));
  const now = new Date(Math.floor(ctx.now.getTime() / H) * H);
  const end = bins[bins.length - 1]!.end;
  let unknown = 0, wet = 0;
  const rows = (['Alpine', 'Mid', 'Base'] as const).map((band) => {
    const z = heights[band]!;
    const bars = bins.map((b, k) => {
      const t = totalAtHeight(s, z, b.start, b.end, ratio);
      if (water[k]! >= PRECIP_CUTOFF) wet++;
      // Hours past the model's end, or wet ones without the temperature by height: not known, so blank and not dry.
      if (t.unknownHours) unknown++;
      if (!b.idx.length || t.unknownHours) return { value: NaN, text: '', color: '' };
      const a = amountText(t, water[k]!);
      const rate = water[k]! / binHours;
      const [r, g, bl] = a.kind === 'dry' ? [0, 0, 0] : rampColor(precipRamp(a.kind), Math.max(PRECIP_CUTOFF, rate));
      return { value: a.kind === 'dry' ? 0 : water[k]!, text: a.text, color: `rgb(${r},${g},${bl})` };
    });
    const tot = totalAtHeight(s, z, now, end, ratio);
    const parts = [];
    if (tot.rainMm >= 0.5) parts.push(`${formatMmNumber(tot.rainMm)} ${unitLabel('rain')}`);
    if (tot.snowCm >= 0.5) parts.push(`${formatCmNumber(tot.snowCm)} ${unitLabel('snow')}`);
    const sum = parts.join(' · ');
    const total = tot.unknownHours ? (sum ? `at least ${sum}` : '–') : sum || `0 ${unitLabel('rain')}`;
    return { label: band === 'Alpine' ? 'Peak' : band, sub: formatElevation(z), pin: band === youBand, total, bars };
  });
  if (unknown && unknown === wet) return HEIGHTS_NOT_LOADED;
  return { kind: 'height-bars', title: 'By height × time', meta: 'total from now', times: bins.map((b) => b.start), binHours, cursor: ctx.cursor, rows, note: unknown ? 'Blank bars: the temperatures by height have not loaded for those hours, so rain or snow is not known there.' : undefined };
}

export function precipDetails(ctx: DetailContext): Card[] {
  const s = ctx.pin.series;
  if (!s || ctx.index < 0) return [];
  // Round 5 (Kaden, Dec 15 2026): the three heights over time.
  const hb = heightBars(ctx, ctx.bands);
  return hb ? [hb] : [];
}

export function precipInView(view: ViewSample): string | null {
  if (!view.cells.length) return null;
  const top = view.cells.reduce((a, b) => (b.value > a.value ? b : a));
  const parts: string[] = [];
  if (top.value < PRECIP_CUTOFF) parts.push('dry everywhere');
  else {
    const kind = typeFromShare(snowShare(top.value, top.second ?? 0));
    const name = view.nameAt(top.lon, top.lat);
    parts.push(`heaviest ${formatRate(top.value)} ${kind}${name ? ` near ${name}` : ''}`);
  }
  if (view.freezing) parts.push(`freezing level ${formatElevationNumber(Math.round(view.freezing[0] / 50) * 50)}–${formatElevation(Math.round(view.freezing[1] / 50) * 50)}`);
  return `In view: ${parts.join(' · ')}`;
}

/** First footer line: the snow ratio in use, and what Kuchera gives here for the window's snowy hours. */
export function precipFooter(ctx: DetailContext): string[] {
  const s = ctx.pin.series;
  const setting = ratioSetting(ctx);
  const label = setting === 'kuchera' ? 'Kuchera' : `${setting} (fixed)`;
  if (!s) return [`Snow ratio ${label}`];
  const z = Math.max(0, ctx.pin.elevation ?? 0);
  const k: number[] = [];
  s.times.forEach((t, i) => {
    if (t < ctx.start || t > ctx.end || typeAt(ctx, i) === 'dry' || typeAt(ctx, i) === 'rain') return;
    const r = ratioFor('kuchera', s, i, z);
    if (r !== null) k.push(r);
  });
  const range = k.length ? ` · Kuchera here ${Math.round(Math.min(...k))}–${Math.round(Math.max(...k))}:1` : '';
  return [`Snow ratio ${label}${setting === 'kuchera' ? range.replace(' · Kuchera here', ',') : range}`];
}

