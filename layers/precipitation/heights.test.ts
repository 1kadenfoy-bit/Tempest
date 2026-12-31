// Area: weather
// Kaden, Dec 31 2026: "The precip by height graphs only seem to work with hrps". Without the temperatures by height
// every row said 0 mm, whatever fell.
import { describe, expect, it } from 'vitest';
import { bandsAt } from '../../core/elevation/bands';
import { PROFILE_LEVELS, type PointSeries } from '../../core/vocabulary';
import type { Card, DetailContext } from '../contract';
import { precipDetails } from './details';

// The place's midnight, where the bars start.
const T0 = new Date(2026, 11, 31).getTime();
const at = (h: number) => new Date(T0 + h * 3_600_000);

/** 24 wet hours (1 mm each), 0 °C at 1,000 m; `known`: the hours whose temperatures by height are there. */
function ctx(known: (h: number) => boolean, more: Partial<DetailContext['pin']> = {}): DetailContext {
  const hours = Array.from({ length: 24 }, (_, i) => i + 1);
  const values: PointSeries['values'] = { precipitation: hours.map(() => 1), snowfall_water_equivalent: hours.map(() => 0.5) };
  PROFILE_LEVELS.forEach((l, k) => {
    values[`geopotential_height_${l}hPa`] = hours.map((h) => (known(h) ? k * 300 : NaN));
    values[`temperature_${l}hPa`] = hours.map((h) => (known(h) ? 6.5 - k * 1.95 : NaN));
    values[`relative_humidity_${l}hPa`] = hours.map((h) => (known(h) ? 100 : NaN));
  });
  const series: PointSeries = { label: {} as PointSeries['label'], lat: 49.4, lon: -123, times: hours.map(at), stepHours: 1, values };
  return { pin: { series, elevation: 1000, ...more }, index: 0, cursor: at(1), start: at(0), end: at(24), now: at(0), bands: bandsAt(49.4, -123), settings: { ratio: '10:1' }, binHours: 6 } as DetailContext;
}
const bars = (c: Card[]) => { const h = c[0]!; if (h.kind !== 'height-bars') throw new Error(h.kind); return h; };

describe('precipitation by height', () => {
  it('snow on the peak and rain at the base, with every hour known', () => {
    const c = bars(precipDetails(ctx(() => true)));
    expect(c.rows.map((r) => r.total)).toEqual(['24 cm', expect.any(String), '24 mm']);
    expect(c.rows[0]!.bars.every((b) => b.value > 0)).toBe(true);
    expect(c.note).toBeUndefined();
  });
  it('leaves wet hours without temperatures by height blank, never dry, and says so', () => {
    const c = bars(precipDetails(ctx((h) => h <= 12)));
    expect(c.rows[0]!.bars.map((b) => Number.isNaN(b.value))).toEqual([false, false, true, true]);
    expect(c.rows[0]!.total).toBe('at least 12 cm');
    expect(c.note).toContain('Blank bars');
  });
  it('says the graphs are not loaded when no wet hour has them', () => {
    expect(precipDetails(ctx(() => false))[0]).toMatchObject({ kind: 'status', text: 'Graphs by height not loaded yet' });
  });
  it('says so for a model that publishes no temperatures by height', () => {
    expect(precipDetails(ctx(() => false, { noHeights: ['ECMWF IFS'] }))[0]).toMatchObject({ kind: 'status', text: 'No graphs by height from ECMWF IFS' });
  });
});
