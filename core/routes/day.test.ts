// Area: routes
import { describe, expect, it } from 'vitest';
import type { PointSeries } from '../vocabulary';
import { checksFor } from './checks';
import { backAt, degreesOf, fallsBetween, highPoint, lightLeft, sampleAt, tripDay, weatherThere, type Walk } from './day';

const T0 = Date.UTC(2026, 11, 26, 0);
const at = (h: number) => new Date(T0 + h * 3_600_000);
/** A plain hourly forecast with no heights: 2 m values only. */
const series = (over: Record<string, number[]> = {}, n = 48): PointSeries => ({
  times: Array.from({ length: n }, (_, i) => at(i)), stepHours: 1, lat: 49.9, lon: -123,
  values: { temperature_2m: Array(n).fill(-5), relative_humidity_2m: Array(n).fill(80), wind_speed_10m: Array(n).fill(20), wind_gusts_10m: Array.from({ length: n }, (_, i) => (i === 34 ? 65 : 30)), wind_direction_10m: Array(n).fill(180), precipitation: Array(n).fill(1), snowfall_water_equivalent: Array(n).fill(1), ...over },
} as unknown as PointSeries);
/** Up for 4 h to 1,500 m and back in 2. */
const walk = (startHour: number): Walk => ({
  samples: [0, 1, 2, 3, 4, 5, 6].map((k) => ({ lng: -123, lat: 49.9, d: k * 1000, e: k <= 4 ? 500 + k * 250 : 1500 - (k - 4) * 500, s: 10 })),
  hours: [0, 1, 2, 3, 4, 5, 6], start: at(startHour),
});

describe('one day of a trip', () => {
  it('knows where the walker is at a time, and when they are back', () => {
    const w = walk(30);
    expect(sampleAt(w, at(20))).toBe(0);
    expect(sampleAt(w, at(33))).toBe(3);
    expect(sampleAt(w, at(60))).toBe(6);
    expect(backAt(w)).toEqual(at(36));
    expect(highPoint(w.samples)).toBe(4);
  });

  it('reads the high point at the hour it is reached, with wind chill from the air and wind there', () => {
    const d = tripDay(series({ temperature_2m: Array.from({ length: 48 }, (_, i) => (i === 34 ? -9 : -5)) }), walk(30), 0)!;
    expect(d.top).toEqual(at(34));
    expect(d.at.temp).toBe(-9);
    expect(d.at.feels).toBeLessThan(-14);
    expect(d.at.inCloud).toBeNull();
  });

  it('counts the new snow of the 24 hours up to the high point, and the rain of the walk only', () => {
    // 1 mm of snow water an hour at 10 to 1 is 1 cm an hour.
    expect(tripDay(series(), walk(30), 0)!.newSnowCm).toBeCloseTo(24);
    const wet = tripDay(series({ snowfall_water_equivalent: Array(48).fill(0) }), walk(30), 0)!;
    expect(wet.newSnowCm).toBeCloseTo(0);
    expect(wet.rainMm).toBeCloseTo(6);
  });

  it('finds the strongest gust of the walk', () => {
    expect(tripDay(series(), walk(30), 0)!.gust!.kmh).toBe(65);
    expect(tripDay(series(), walk(20), 0)!.gust!.kmh).toBe(30);
  });

  it('says nothing for a day the forecast does not reach', () => {
    expect(tripDay(series(), walk(72), 0)).toBeNull();
    expect(weatherThere(series(), 1000, at(100), 0)).toBeNull();
    expect(fallsBetween(series(), 1000, at(60), at(70)).snowCm).toBeNaN();
  });

  it('counts the light left when back', () => {
    expect(lightLeft(walk(10), at(17))).toBeCloseTo(1);
    expect(lightLeft(walk(10), at(15))).toBeCloseTo(-1);
    expect(lightLeft(walk(10), null)).toBeNull();
    expect(degreesOf(100)).toBeCloseTo(45);
  });
});

describe('check first', () => {
  const calm = { light: 2, lastLight: at(1), gust: { kmh: 20, t: at(0) }, rainMm: 0, snowLying: true, avalanche: null, alerts: null, permit: false };
  const marks = (x: Partial<typeof calm>) => Object.fromEntries(checksFor({ ...calm, ...x }).map((c) => [c.id, c.mark]));
  it('marks little light, strong gusts and rain on snow', () => {
    expect(marks({})).toEqual({ light: 'fine', gust: 'fine' });
    expect(marks({ light: 0.5 }).light).toBe('look');
    expect(marks({ light: -1 }).light).toBe('look');
    expect(marks({ gust: { kmh: 60, t: at(0) } }).gust).toBe('look');
    expect(marks({ rainMm: 3 }).rain).toBe('look');
    expect(marks({ rainMm: 3, snowLying: false }).rain).toBe('fine');
  });
  it('says first when a permit is needed', () => {
    expect(checksFor({ ...calm, permit: true })[0]).toMatchObject({ id: 'permit', mark: 'look' });
  });
  it('passes the avalanche rating on as issued, with no mark of its own', () => {
    const [c] = checksFor({ ...calm, light: null, gust: null, avalanche: { rating: '3 - Considerable', note: 'Avalanche Canada', colour: '#F7941E' } });
    expect(c).toMatchObject({ mark: 'issued', title: '3 - Considerable', colour: '#F7941E' });
  });
});
