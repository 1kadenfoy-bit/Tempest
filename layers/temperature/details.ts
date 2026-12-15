// Temperature details (v8 20-TempUp, 21-TempScroll) and settings (22).
// Every number comes from the pin's series: the model's profile at the pin's
// cell, read at the pin's ground height, at real model hours.
import { rampColor } from '../../core/color/ramp';
import { gridHeights } from '../../core/elevation/grid';
import { freezingLevels, terrainTemperatures } from '../../core/temperature/profile';
import { timeBins } from '../../core/time/bins';
import { formatDegrees, formatTemp, formatTempNumber, formatTempSigned, tempValue, unitLabel } from '../../core/units/format';
import type { Card, DetailContext, Setting, ViewSample } from '../contract';
import { TEMP_RANGE, temperatureGradient, temperatureRamp } from './fill';

export interface PinValues { times: Date[]; temp: number[]; feels: number[]; kind: string[]; freezing: (number | null)[] }

const ramp = temperatureRamp();
const rgba = (c: number, a: number) => { const [r, g, b] = rampColor(ramp, c); return `rgba(${r},${g},${b},${a})`; };

export const settings: Setting[] = [
  { key: 'map', title: 'MAP SHOWS', kind: 'segmented', options: [{ value: 'air', label: 'Air temperature' }, { value: 'feels', label: 'Feels-like' }], default: 'air' },
];
export const settingsNote = 'Always 2 m above the terrain, corrected per pixel.';

/**
 * Feels like as a sum (Kaden, Dec 15 2026): the air, plus what the wind
 * takes away (wind chill) and what the humidity adds (humidex). The app's
 * feels-like uses one of the two at a time; the other is 0.
 */
function feelsSum(v: PinValues, i: number): Card | null {
  const t = v.temp[i]!, f = v.feels[i]!;
  if (!Number.isFinite(t) || !Number.isFinite(f)) return null;
  const d = f - t;
  const wind = v.kind[i] === 'wind chill' ? d : 0;
  const humid = v.kind[i] === 'humidex' ? d : 0;
  const delta = (x: number) => { const n = Math.round(tempValue(t + x)) - Math.round(tempValue(t)); return n === 0 ? `0°` : `${n > 0 ? '+' : '−'}${Math.abs(n)}°`; };
  return {
    kind: 'sum', title: 'FEELS LIKE',
    total: { label: 'Feels like', text: formatDegrees(f, false), color: rgba(f, 1) },
    base: { label: 'Air', text: formatDegrees(t, false), color: rgba(t, 1) },
    factors: [{ label: 'Wind', text: delta(wind) }, { label: 'Humidity', text: delta(humid) }],
  };
}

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
    kind: 'height-time', title: 'HEIGHT × TIME', times: bins.map((b) => b.start), binHours, heights: g.heights, cursor: ctx.cursor,
    cells, pinRow: g.pinRow, lines: [{ label: `${formatDegrees(0, false)} freezing`, heights: fl }],
    legend: { gradient: temperatureGradient(), unit: unitLabel('temp'), ticks: [-20, -10, 0, 10, 20].map((x) => ({ at: (x - min) / (max - min), text: formatTempNumber(x) })) },
  };
}

export function temperatureDetails(v: PinValues | null, ctx: DetailContext): Card[] {
  if (!v || ctx.index < 0 || !Number.isFinite(v.temp[ctx.index])) return [];
  // Round 5 (Kaden, Dec 15 2026): the sum under the bars, then the height × time grid.
  const cards: Card[] = [];
  const sum = feelsSum(v, ctx.index);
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
