// Area: maps
import { expect, it } from 'vitest';
import type { PointSeries } from '../vocabulary';
import { fallsAround, fallsWithin, fallStepAt } from './weather';

const H = 3_600_000, at = (h: number) => new Date(Date.UTC(2027, 0, 2) + h * H);
const series = (hours: number[], mm: number[], snow = mm): PointSeries => ({ times: hours.map(at), stepHours: hours[1]! - hours[0]!, values: { precipitation: mm, snowfall_water_equivalent: snow } }) as unknown as PointSeries;

it('reads the rain falling at a time, not what fell before it', () => {
  // 5 mm between 10 and 11; a step's amount is for the hours before its time.
  const s = series([9, 10, 11, 12], [0, 0, 5, 0], [0, 0, 0, 0]);
  expect(fallStepAt(s, at(10.5))).toBe(2);
  expect(fallStepAt(s, at(11))).toBe(2);
  expect(fallStepAt(s, at(11.5))).toBe(3);
  expect(fallStepAt(s, at(13))).toBe(-1);
  expect(fallsWithin(s, 500, at(10), at(11)).rainMm).toBe(5);
  expect(fallsWithin(s, 500, at(9), at(10)).rainMm).toBe(0);
  expect(fallsWithin(s, 500, at(10.5), at(12)).rainMm).toBe(2.5);
  expect(fallsWithin(s, 500, at(20), at(21)).mm).toBeNaN();
});

it('gives the same three hours whatever the length of the forecast’s steps, at the chosen snow ratio', () => {
  const hourly = series([9, 10, 11, 12, 13], [1, 1, 1, 1, 1]), long = series([6, 12, 18], [6, 6, 6]);
  for (const s of [hourly, long]) for (const t of [10.5, 10.75, 11]) {
    expect(fallsAround(s, 500, at(t), 3).mm).toBeCloseTo(3);
    expect(fallsAround(s, 500, at(t), 3, '7:1').snowCm).toBeCloseTo(2.1);
  }
});
