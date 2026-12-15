// Temperature details (v8 20-TempUp, 21-TempScroll) and settings (22).
// Every number comes from the pin's series: the model's profile at the pin's
// cell, read at the pin's ground height, at real model hours.
import { rampColor } from '../../core/color/ramp';
import { gridHeights } from '../../core/elevation/grid';
import { dewPoint } from '../../core/temperature/feels-like';
import { freezingLevels, terrainTemperatures } from '../../core/temperature/profile';
import { timeBins } from '../../core/time/bins';
import { crossings as rawCrossings, type Crossing } from '../../core/time/crossings';
import { isDaylight } from '../../core/time/sun';
import { formatDegrees, formatSpeed, formatTemp, formatTempNumber, formatTempSigned, formatWhen, tempValue, unitLabel } from '../../core/units/format';
import type { Card, DetailContext, Setting, ViewSample } from '../contract';
import { TEMP_RANGE, temperatureGradient, temperatureRamp } from './fill';

/** Crossings to the nearest hour: they are "about", from hourly model steps. */
const crossings = (...a: Parameters<typeof rawCrossings>): Crossing[] => rawCrossings(...a).map((c) => ({ ...c, time: new Date(Math.round(c.time.getTime() / 3_600_000) * 3_600_000) }));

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

function freezeThaw(v: PinValues, ctx: DetailContext): Card {
  const s = ctx.pin.series!;
  const cross = crossings(v.times, v.temp, 0).filter((c) => c.time >= ctx.start && c.time <= ctx.end);
  if (!cross.length) {
    const t = v.temp[ctx.index]!;
    return { kind: 'status', icon: 'snowflake', text: `Freeze-thaw: none in this window · ${t < 0 ? 'below' : 'above'} ${formatTemp(0)} throughout the model’s hours here` };
  }
  const text = cross.map((c, n) => `${c.dir}${n === cross.length - 1 && c.time > ctx.now ? ' about' : ''} ${formatWhen(c.time, n ? cross[n - 1]!.time : ctx.start)}`).join(', ');
  // A refreeze at night after a thaw of 3 hours or more: a crust is likely.
  let note: string | undefined;
  cross.forEach((c, n) => {
    const prev = cross[n - 1];
    const thawHours = prev && prev.dir === 'up' ? (c.time.getTime() - prev.time.getTime()) / 3_600_000 : 0;
    if (c.dir === 'down' && !isDaylight(c.time, s.lat, s.lon) && thawHours >= 3) note = 'Snow surface likely crusted overnight';
  });
  return { kind: 'status', icon: 'snowflake', text: `Freeze-thaw: crossed ${formatTemp(0)} ${text}`, note };
}

function hourly(v: PinValues, ctx: DetailContext): Card {
  const s = ctx.pin.series!;
  const rows: string[][] = [];
  v.times.forEach((t, k) => {
    if (t < ctx.start || t > ctx.end || !Number.isFinite(v.temp[k])) return;
    const t2 = s.values.temperature_2m?.[k] ?? NaN;
    const rh = s.values.relative_humidity_2m?.[k] ?? NaN;
    const wind = s.values.wind_speed_10m?.[k] ?? NaN;
    const kind = v.kind[k] === 'air' ? '' : ` ${v.kind[k]}`;
    rows.push([
      formatWhen(t, ctx.cursor),
      formatTemp(v.temp[k]!),
      `${formatTempNumber(v.feels[k]!)}${kind}`,
      Number.isFinite(rh) ? `${Math.round(rh)}%` : '–',
      Number.isFinite(t2) && Number.isFinite(rh) ? formatDegrees(dewPoint(t2, rh), false) : '–',
      Number.isFinite(wind) ? formatSpeed(wind) : '–',
    ]);
  });
  return { kind: 'expandable', title: 'Hourly detail', caption: 'Humidity, dew point, feels-like index and the wind it used', header: ['Time', 'Air', 'Feels', 'Humidity', 'Dew point', 'Wind 10 m'], rows };
}

export function temperatureDetails(v: PinValues | null, ctx: DetailContext): Card[] {
  if (!v || ctx.index < 0 || !Number.isFinite(v.temp[ctx.index])) return [];
  // Round 5 (Kaden, Dec 15 2026): the sum under the bars, the height × time grid, freeze-thaw and the hourly table.
  const cards: Card[] = [];
  const sum = feelsSum(v, ctx.index);
  if (sum) cards.push(sum);
  const grid = heightTime(ctx);
  if (grid) cards.push(grid);
  cards.push(freezeThaw(v, ctx), hourly(v, ctx));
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
