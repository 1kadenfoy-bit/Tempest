// Area: weather
import { describe, expect, it } from 'vitest';
import { uvCategory, uvPosition, uvRamp, UV_STOPS } from './uv';
import { dayKey, pinBreakdown, uvIndexAt, uvShown, uvValue, type SunState } from './state';
import { formatElevationGap, formatFactor, formatUvIndex } from '../units/format';
import type { PointSeries } from '../vocabulary';

describe('UV index scale', () => {
  it('uses ECCC’s categories on the rounded value', () => {
    expect([0, 2.4, 2.5, 5.4, 5.5, 7.4, 8, 10.4, 10.5, 14].map((v) => uvCategory(v).name)).toEqual([
      'Low', 'Low', 'Moderate', 'Moderate', 'High', 'High', 'Very high', 'Very high', 'Extreme', 'Extreme',
    ]);
  });

  it('places each whole number on the legend and colours from 1 to 11', () => {
    expect(uvPosition(1)).toBe(0);
    expect(uvPosition(6)).toBeCloseTo(0.5);
    expect(uvPosition(15)).toBe(1);
    const r = uvRamp();
    expect(r.colors).toHaveLength(UV_STOPS.length);
    expect(r.cutoff).toBe(0.5);
  });

  it('shows one decimal under 3 and whole numbers above', () => {
    expect([0, 0.04, 1.25, 2.96, 3.4, 7.6].map(formatUvIndex)).toEqual(['0.0', '0.0', '1.3', '3.0', '3', '8']);
  });
});

describe('the pin’s UV steps', () => {
  const h = (k: number) => new Date(Date.UTC(2026, 11, 12, k));
  const series = {
    label: { source: 'x', model: 'ncep_gfs013', run: h(0), gridKm: 13, licence: '', attribution: '', fetchedAt: h(0), offline: false },
    lat: 49, lon: -123, stepHours: 1,
    times: [h(18), h(19), h(20), h(23)],
    values: { uv_index: [0.5, 1, 1.2, 0.1], uv_index_clear_sky: [0.8, 1.3, 1.4, NaN] },
  } as PointSeries;

  it('reads the step that holds the time (hourly, then every 3 hours)', () => {
    expect(uvIndexAt(series, h(19))).toBe(1);
    expect(uvIndexAt(series, new Date(h(20).getTime() + 30 * 60_000))).toBe(2);
    expect(uvIndexAt(series, new Date(h(23).getTime() + 2 * 3_600_000))).toBe(3);
    expect(uvIndexAt(series, h(17))).toBe(-1);
    expect(uvIndexAt(series, new Date(h(23).getTime() + 3 * 3_600_000))).toBe(-1);
  });

  it('gives the clouds’ value or the clear sky’s, and nothing for a missing one', () => {
    expect(uvValue(series, 2)).toBe(1.2);
    expect(uvValue(series, 2, true)).toBe(1.4);
    expect(uvValue(series, 3, true)).toBeNull();
    expect(uvValue(series, -1)).toBeNull();
  });

  it('corrects the pin’s value for its height and the snow on its day, and shows either', () => {
    const s = {
      series, adjust: { elevation: 1500, ground: 500, snow: { [dayKey(h(20))]: { model: 'HRDPS', line: 800, share: 0.6 } } },
    } as unknown as SunState;
    const b = pinBreakdown(s, 2)!;
    expect(b.height).toBeCloseTo(1.1);
    expect(b.snowF).toBeCloseTo(1.15);
    expect(b.total).toBeCloseTo(1.2 * 1.1 * 1.15);
    expect(uvShown(s, 2, false, true)).toBeCloseTo(b.total);
    expect(uvShown(s, 2, false, false)).toBe(1.2);
    // Before the height and snow are known, the corrected value is the model's.
    expect(uvShown({ ...s, adjust: null }, 2, false, true)).toBe(1.2);
  });
});

describe('the breakdown’s numbers', () => {
  it('writes factors and height gaps with their signs', () => {
    expect(formatFactor(1.08)).toBe('×1.08');
    expect(formatElevationGap(799.6, 'metric')).toBe('+800 m');
    expect(formatElevationGap(-300, 'metric')).toBe('−300 m');
    expect(formatElevationGap(0, 'metric')).toBe('0 m');
  });
});
