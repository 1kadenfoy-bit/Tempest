// Area: weather
import { expect, it } from 'vitest';
import type { PointSeries } from '../../core/vocabulary';
import { withObserved } from './observed';

const T0 = Date.UTC(2026, 11, 30, 12);
/** 24 hours ending at T0, with the model's rain in some of them. */
const day = (mm: (hour: number) => number) => ({
  stepHours: 1,
  times: Array.from({ length: 24 }, (_, k) => new Date(T0 - (23 - k) * 3_600_000)),
  values: { precipitation: Array.from({ length: 24 }, (_, k) => mm(k)), snowfall_water_equivalent: Array.from({ length: 24 }, () => 0) },
}) as unknown as PointSeries;
const rain = (s: PointSeries) => withObserved(s, [{ end: new Date(T0), hours: 24, mm: 12, prelim: false }])!.values.precipitation as number[];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

it('spreads a day\'s total over the hours the model had rain in, and keeps the total', () => {
  const p = rain(day((k) => (k < 6 ? 1 : 0)));
  expect(p.slice(0, 6).every((x) => Math.abs(x - 2) < 1e-9)).toBe(true);
  expect(p.slice(6).every((x) => x === 0)).toBe(true);
  expect(sum(p)).toBeCloseTo(12);
});

it('spreads it evenly where the model had next to none of it', () => {
  expect(rain(day((k) => (k === 3 ? 0.2 : 0))).every((x) => Math.abs(x - 0.5) < 1e-9)).toBe(true);
});

it('keeps a 6-hour total even, as Canada\'s are', () => {
  const p = withObserved(day((k) => (k === 23 ? 5 : 0)), [{ end: new Date(T0), hours: 6, mm: 3, prelim: false }])!.values.precipitation as number[];
  expect(p.slice(18)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
});
