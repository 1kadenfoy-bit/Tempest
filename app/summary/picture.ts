// The Summary as one picture (Kaden, Dec 24 2026, the first of five designs):
// the sky, temperature, freezing level, rain and snow, wind and the avalanche
// danger, one under the other on one time line. The numbers are the layers'
// own bars; only the sky and which kind of precipitation leads a bar are read
// here. Drawn by app/shell/cards-picture.ts.
import { decksOf, skyCover } from '../../core/clouds/clouds';
import { sunAltitude } from '../../core/sun/astro';
import { cloudColumn } from '../../core/routes/day';
import { freezingLevels } from '../../core/temperature/profile';
import { timeBins } from '../../core/time/bins';
import type { PointSeries } from '../../core/vocabulary';
import type { Bars, Card } from '../../layers/contract';

export type Picture = Extract<Card, { kind: 'picture' }>;
export type Sky = Picture['sky'][number]['form'];

/** From these shares of the sky on, a sun or moon goes behind a cloud, then the cloud stands alone (weather observers' "partly" and "mostly" cloudy). */
const PARTLY = 0.32;
const MOSTLY = 0.88;
/** The sun's upper edge meets the horizon, with the air's bending of light, at this height (degrees). */
const HORIZON = -0.833;

/** The share of the sky covered at step i over the pin at `ground` metres, from the humidity by height as the Clouds layer reads it, over the model's own ground; null where there is no humidity. */
export function coverAtStep(s: PointSeries, i: number, ground: number, modelGround: number | null): number | null {
  const col = cloudColumn(s, i, modelGround);
  return col && skyCover(decksOf(col, ground)).total;
}

export function skyForm(cover: number | null, up: boolean, falls: 'rain' | 'mixed' | 'snow' | null): Sky | null {
  if (falls) return falls;
  if (cover === null) return null;
  if (cover >= MOSTLY) return 'cloud';
  if (cover >= PARTLY) return up ? 'sun-cloud' : 'moon-cloud';
  return up ? 'sun' : 'moon';
}

export interface PictureInput {
  series: PointSeries;
  lat: number; lng: number;
  /** The ground at the pin (m). */
  ground: number;
  /** The forecast model's own ground there (m); null until it is known. */
  modelGround: number | null;
  start: Date; end: Date; cursor: Date; now: Date; binHours: number;
  temperature: Bars | null; precipitation: Bars | null; wind: Bars | null;
  /** What falls at a step, or null for nothing. */
  fallsAt(i: number): 'rain' | 'mixed' | 'snow' | null;
  danger: Extract<Card, { kind: 'danger-table' }> | null;
  units: { temperature: string; precipitation: string; wind: string };
}

export function pictureCard(x: PictureInput): Picture {
  const s = x.series, H = 3_600_000;
  const levels = freezingLevels(s);
  const bins = timeBins(s.times, x.start, x.end, x.binHours);
  const known = (b: { idx: number[] }) => b.idx.map((i) => levels[i]).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  return {
    kind: 'picture', start: x.start, end: x.end, cursor: x.cursor, now: x.now, binHours: x.binHours, units: x.units, pin: x.ground,
    sky: bins.flatMap((b) => {
      if (!b.idx.length) return [];
      // The hour in the middle of the bar for the sky; for what falls, its wettest hour.
      const mid = b.idx[Math.floor((b.idx.length - 1) / 2)]!;
      const wettest = b.idx.reduce((a, i) => ((s.values.precipitation?.[i] ?? 0) > (s.values.precipitation?.[a] ?? 0) ? i : a));
      const at = new Date((b.start.getTime() + b.end.getTime()) / 2);
      const form = skyForm(coverAtStep(s, mid, x.ground, x.modelGround), sunAltitude(at, x.lat, x.lng) > HORIZON, x.fallsAt(wettest));
      return form ? [{ at, form }] : [];
    }),
    temperature: x.temperature,
    freezing: bins.flatMap((b) => {
      const z = known(b);
      return b.idx.length ? [{ at: new Date(b.start.getTime() + (x.binHours * H) / 2), height: z.length ? z.reduce((a, v) => a + v, 0) / z.length : null }] : [];
    }),
    precipitation: x.precipitation,
    wind: x.wind,
    danger: x.danger,
  };
}
