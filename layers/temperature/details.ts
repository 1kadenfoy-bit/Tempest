// Temperature details (v8 20-TempUp, 21-TempScroll) and settings (22).
// Every number comes from the pin's series: the model's profile at the pin's
// cell, read at the pin's ground height, at real model hours.
import { rampColor } from '../../core/color/ramp';
import { gridHeights } from '../../core/elevation/grid';
import { freezingLevels, terrainTemperatures } from '../../core/temperature/profile';
import { timeBins } from '../../core/time/bins';
import { formatDegrees, formatTemp, formatTempNumber, formatTempSigned, unitLabel } from '../../core/units/format';
import type { Card, DetailContext, Setting, ViewSample } from '../contract';
import type { FeelsInput, FeelsModel } from '../../core/temperature/feels/models';
import { feelsCard, feelsSetting } from './feels';
import { TEMP_RANGE, temperatureGradient, temperatureRamp } from './fill';

/** The pin's values at each step: temperature at its height, the picked model's feels-like and what it was worked out from. */
export interface PinValues { times: Date[]; temp: number[]; feels: number[]; inputs: (FeelsInput | null)[]; model: FeelsModel; freezing: (number | null)[] }

const ramp = temperatureRamp();
const rgba = (c: number, a: number) => { const [r, g, b] = rampColor(ramp, c); return `rgba(${r},${g},${b},${a})`; };

export const settings: Setting[] = [
  { key: 'map', title: 'Map shows', kind: 'segmented', options: [{ value: 'air', label: 'Air temperature' }, { value: 'feels', label: 'Feels-like' }], default: 'air' },
  // Kaden, Dec 20 2026: also picked from the button beside FEELS LIKE.
  feelsSetting,
];
export const settingsNote = 'Always 2 m above the terrain, corrected per pixel. The feels-like model is for the pin; the map’s feels-like is the Simple one.';

/**
 * Height × time (Kaden, Dec 15 2026): the temperature at each height from
 * the valley floors to the peaks, in the same columns as the bars, with only
 * the freezing level drawn as a line and the pin's row outlined.
 */
function heightTime(ctx: DetailContext): Card | null {
  const s = ctx.pin.series!;
  const binHours = ctx.binHours ?? 3;
  const bins = timeBins(s.times, ctx.start, ctx.end, binHours);
  if (!bins.length) return null;
  const z = Math.max(0, ctx.pin.elevation ?? 0);
  const g = gridHeights(z, ctx.bands.valleyTop, ctx.bands.alpineBottom);
  const avg = (a: number[]) => { const f = a.filter(Number.isFinite); return f.length ? f.reduce((x, y) => x + y, 0) / f.length : NaN; };
  const cells = g.heights.map((h) => {
    const temps = terrainTemperatures(s, h);
    return bins.map((b) => {
      const t = avg(b.idx.map((i) => temps[i]!));
      return Number.isFinite(t) ? { color: rgba(t, 1), text: formatTemp(t) } : { color: '', text: '–' };
    });
  });
  const levels = freezingLevels(s);
  const fl = bins.map((b) => { const x = avg(b.idx.map((i) => levels[i] ?? NaN)); return Number.isFinite(x) ? x : null; });
  const [min, max] = TEMP_RANGE;
  return {
    kind: 'height-time', title: 'Height × time', times: bins.map((b) => b.start), binHours, heights: g.heights, air: !!ctx.bands.flat, cursor: ctx.cursor,
    cells, pinRow: g.pinRow, lines: [{ label: `${formatDegrees(0, false)} freezing`, heights: fl }],
    legend: { gradient: temperatureGradient(), unit: unitLabel('temp'), ticks: [-20, -10, 0, 10, 20].map((x) => ({ at: (x - min) / (max - min), text: formatTempNumber(x) })) },
  };
}

export function temperatureDetails(v: PinValues | null, ctx: DetailContext): Card[] {
  if (!v || ctx.index < 0 || !Number.isFinite(v.temp[ctx.index])) return [];
  // Round 5 (Kaden, Dec 15 2026): the sum under the bars, then the height × time grid.
  const cards: Card[] = [];
  const sum = feelsCard(v.model, v.inputs[ctx.index] ?? null);
  if (sum) cards.push(sum);
  const grid = heightTime(ctx);
  if (grid) cards.push(grid);
  return cards;
}

export function temperatureInView(view: ViewSample): string | null {
  const cells = view.cells.filter((c) => Number.isFinite(c.value));
  if (!cells.length) return null;
  const warm = cells.reduce((a, b) => (b.value > a.value ? b : a));
  const cold = cells.reduce((a, b) => (b.value < a.value ? b : a));
  const where = (c: { lon: number; lat: number }, prep: string) => { const n = view.nameAt(c.lon, c.lat); return n ? ` ${prep} ${n}` : ''; };
  return `In view: warmest ${formatTempSigned(warm.value)}${where(warm, 'at')} · coldest ${formatTempSigned(cold.value)}${where(cold, 'on')}`;
}
