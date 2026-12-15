// Wind details (v8 25-WindUp, 26-WindScroll) and settings (27). Every number
// comes from the pin's series: the model's wind profile at the pin's cell,
// read at the pin's ground height, at real model hours.
import { rampColor } from '../../core/color/ramp';
import { compass, terrainWind, windProfileAt } from '../../core/wind/wind';
import { formatBearing, formatSpeed, formatWhen, unitLabel } from '../../core/units/format';
import { PROFILE_LEVELS } from '../../core/vocabulary';
import type { Card, DetailContext, Setting, ViewSample } from '../contract';
import { WIND_RANGE, windGradient, windRamp } from './fill';
import { gridHeights } from '../../core/elevation/grid';
import { timeBins } from '../../core/time/bins';

export interface PinWind { times: Date[]; speed: number[]; gust: number[]; dir: number[] }

const ramp = windRamp();
const color = (s: number) => { const [r, g, b] = rampColor(ramp, s); return `rgb(${r},${g},${b})`; };

/** The settings, labelled in the units chosen in app settings (read when the panel opens). Thresholds stay km/h underneath. */
export const settings = (): Setting[] => [
  { key: 'map', title: 'MAP SHOWS', kind: 'segmented', options: [{ value: 'speed', label: 'Speed' }, { value: 'gusts', label: 'Gusts' }], default: 'speed' },
];
export const settingsNote = (): string => `Wind at the terrain, from 10 m wind and pressure levels. Colours stop at ${formatSpeed(60)}; readouts always show the real value.`;

/** The mean direction of a few winds (by their u and v), in degrees it comes from. */
function meanDir(dirs: number[], speeds: number[]): number {
  let u = 0, w = 0;
  dirs.forEach((d, k) => { const r = (d * Math.PI) / 180, sp = speeds[k] ?? 1; u += Math.sin(r) * sp; w += Math.cos(r) * sp; });
  return u === 0 && w === 0 ? NaN : (((Math.atan2(u, w) * 180) / Math.PI) + 360) % 360;
}

/**
 * Height × time (Kaden, Dec 15 2026): the average wind at each height from
 * the valley floors to the peaks, in the same columns as the bars, the pin's
 * row outlined, and arrows showing where it blows. No threshold line.
 */
function heightTime(ctx: DetailContext, ground: (i: number) => number): Card | null {
  const s = ctx.pin.series!;
  if (s.values.geopotential_height_850hPa === undefined) return null;
  const binHours = ctx.binHours ?? 3;
  const bins = timeBins(s.times, ctx.start, ctx.end, binHours);
  if (!bins.length) return null;
  const z = Math.max(0, ctx.pin.elevation ?? 0);
  const g = gridHeights(z, ctx.bands.valleyTop, ctx.bands.alpineBottom);
  const profiles = new Map<number, ReturnType<typeof windProfileAt>>();
  const prof = (i: number) => { if (!profiles.has(i)) profiles.set(i, windProfileAt(s.values, i, PROFILE_LEVELS)); return profiles.get(i)!; };
  const arrows: number[][] = [];
  const cells = g.heights.map((h) => {
    const row: number[] = [];
    arrows.push(row);
    return bins.map((b) => {
      const w = b.idx.flatMap((i) => { const p = prof(i); return p ? [terrainWind(p, h, ground(i))] : []; });
      if (!w.length) { row.push(NaN); return { color: '', text: '–' }; }
      const sp = w.reduce((a, x) => a + x.speed, 0) / w.length;
      const gu = Math.max(...w.map((x) => x.gust));
      const d = meanDir(w.map((x) => x.dir), w.map((x) => x.speed));
      row.push(sp < 3 ? NaN : d);
      return { color: color(sp), text: `${formatSpeed(sp)}, gust ${formatSpeed(gu, false)}${Number.isFinite(d) ? ` · from ${compass(d)}` : ''}` };
    });
  });
  const [min, max] = WIND_RANGE;
  return {
    kind: 'height-time', title: 'HEIGHT × TIME', times: bins.map((b) => b.start), binHours, heights: g.heights, cursor: ctx.cursor,
    cells, pinRow: g.pinRow, arrows,
    legend: { gradient: windGradient(), unit: unitLabel('speed'), ticks: [0, 10, 25, 40, 60].map((x) => ({ at: (x - min) / (max - min), text: x === 60 ? `${formatSpeed(x, false)}+` : formatSpeed(x, false) })) },
  };
}

function hourly(v: PinWind, ctx: DetailContext): Card {
  const s = ctx.pin.series!;
  const rows: string[][] = [];
  v.times.forEach((t, k) => {
    if (t < ctx.start || t > ctx.end || !Number.isFinite(v.speed[k])) return;
    const s10 = s.values.wind_speed_10m?.[k] ?? NaN;
    rows.push([
      formatWhen(t, ctx.cursor),
      formatSpeed(v.speed[k]!),
      formatSpeed(v.gust[k]!),
      formatBearing(compass(v.dir[k]!), v.dir[k]!),
      Number.isFinite(s10) ? formatSpeed(s10) : '–',
    ]);
  });
  return { kind: 'expandable', title: 'Hourly detail', caption: 'Speed, gusts and direction by hour', header: ['Time', 'Speed', 'Gusts', 'From', 'Model 10 m'], rows };
}

export function windDetails(v: PinWind | null, ctx: DetailContext, ground: (i: number) => number = () => 0): Card[] {
  if (!v || ctx.index < 0 || !Number.isFinite(v.speed[ctx.index])) return [];
  // Round 5 (Kaden, Dec 15 2026): the height × time grid, then the hourly table.
  const cards: Card[] = [];
  const grid = heightTime(ctx, ground);
  if (grid) cards.push(grid);
  cards.push(hourly(v, ctx));
  return cards;
}

/** In view: the strongest gust on screen and where, and the prevailing direction (by compass point, weighted by speed). */
export function windInView(view: ViewSample): string | null {
  const cells = view.cells.filter((c) => Number.isFinite(c.value));
  if (!cells.length) return null;
  const top = cells.reduce((a, b) => (b.value > a.value ? b : a));
  const weight = new Map<string, number>();
  for (const c of cells) if (c.second !== undefined && Number.isFinite(c.second)) { const k = compass(c.second); weight.set(k, (weight.get(k) ?? 0) + c.value); }
  const prevailing = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const n = view.nameAt(top.lon, top.lat);
  return `In view: strongest ${formatSpeed(top.value)} gusts${n ? ` near ${n}` : ''}${prevailing ? ` · prevailing ${prevailing}` : ''}`;
}
