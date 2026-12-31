import { describe, expect, it } from 'vitest';
import type { PointSeries } from '../vocabulary';
import { joinProfile } from './join-profile';

const at = (h: number) => new Date(Date.UTC(2026, 11, 31, h));
const series = (hours: number[], values: PointSeries['values']): PointSeries => ({ label: {} as PointSeries['label'], lat: 49, lon: -123, times: hours.map(at), stepHours: 1, values });

describe('joining a profile to amounts', () => {
  const base = series([0, 1, 2, 3, 4, 5], { precipitation: [1, 1, 1, 1, 1, 1] });
  it('fills between hours 3 apart, and leaves the hours outside missing', () => {
    const got = joinProfile(base, series([1, 4], { temperature_850hPa: [0, 3], precipitation: [9, 9] }));
    expect(got.values.temperature_850hPa).toEqual([NaN, 0, 1, 2, 3, NaN]);
    expect(got.values.precipitation).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it('does not fill a wider gap', () => {
    expect(joinProfile(base, series([0, 5], { temperature_850hPa: [0, 5] })).values.temperature_850hPa).toEqual([0, NaN, NaN, NaN, NaN, 5]);
  });
});
