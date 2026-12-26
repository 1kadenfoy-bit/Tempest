import { describe, expect, it } from 'vitest';
import type { PointSeries } from '../vocabulary';
import { ridgeEdges, type HeightGrid } from './cornice';
import { carriedOver, corniceAt, corniceFacts, windLoad } from './cornice-load';

/** Ground from a formula of metres east and south of its corner, 12 m a cell. */
function ground(size: number, h: (e: number, s: number) => number): HeightGrid {
  const step = 12, data = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) data[j * size + i] = h(i * step, j * step);
  return { data, width: size, height: size, step };
}
/** A ridge running north to south, 1,200 m along: gentle from the west, falling at 45° to the east. */
const ridge = ground(120, (e) => 1500 + (e < 720 ? (e - 720) * 0.15 : (720 - e) * 1));

describe('the edges where a cornice can hang', () => {
  it('finds a ridge once, whole, facing its steep side', () => {
    const edges = ridgeEdges(ridge, 0);
    expect(edges).toHaveLength(1);
    const e = edges[0]!;
    expect((e.x.length - 1) * 12).toBeGreaterThan(900);
    e.x.forEach((x, i) => {
      expect(Math.abs(x * 12 - 720)).toBeLessThan(15);
      expect(e.east[i]).toBeGreaterThan(0.98);
      expect(e.drop[i]).toBeGreaterThan(0.7);
    });
  });

  it('follows a ridge that bends', () => {
    // The edge of a round table, 500 m across the middle.
    const edges = ridgeEdges(ground(140, (e, s) => 1500 - Math.max(0, Math.hypot(e - 840, s - 840) - 400)), 0);
    const e = edges[0]!;
    e.x.forEach((x, i) => {
      const dx = x * 12 - 840, dy = e.y[i]! * 12 - 840, r = Math.hypot(dx, dy);
      expect(Math.abs(r - 400)).toBeLessThan(20);
      expect((e.east[i]! * dx - e.north[i]! * dy) / r).toBeGreaterThan(0.95);
    });
    expect(edges.reduce((n, q) => n + q.x.length * 12, 0)).toBeGreaterThan(0.8 * 2 * Math.PI * 400);
  });

  it('leaves out gentle ridges, steps in a face, even slopes and low ground', () => {
    expect(ridgeEdges(ground(120, (e) => 1500 - Math.abs(e - 720) * 0.4), 0)).toHaveLength(0);
    expect(ridgeEdges(ground(120, (e) => 3000 - e * 0.8), 0)).toHaveLength(0);
    expect(ridgeEdges(ground(120, (e) => 3000 - e * 0.8 - (e > 720 ? 0 : e > 660 ? (e - 720) * 0.75 : -45)), 0)).toHaveLength(0);
    expect(ridgeEdges(ridge, 1600)).toHaveLength(0);
  });
});

/** Ten days of weather: snow on the second day, then a day of wind from `dir` at `kmh` high up. */
function weather(kmh: number, dir: number, snow = 1): PointSeries {
  const n = 240, start = Date.UTC(2026, 11, 1), times = Array.from({ length: n }, (_, i) => new Date(start + i * 3_600_000));
  const each = (v: (i: number) => number) => times.map((_, i) => v(i)), windy = (i: number) => i >= 48 && i < 72;
  const values: PointSeries['values'] = {
    precipitation: each((i) => (i >= 24 && i < 48 ? snow : 0)), temperature_2m: each(() => -4), relative_humidity_2m: each(() => 85),
    wind_speed_10m: each((i) => (windy(i) ? kmh / 2 : 5)), wind_direction_10m: each(() => dir),
  };
  for (const [level, height] of [[925, 750], [850, 1450], [700, 3000]] as const) {
    values[`wind_speed_${level}hPa` as keyof typeof values] = each((i) => (windy(i) ? kmh : 8));
    values[`wind_direction_${level}hPa` as keyof typeof values] = each(() => dir);
    values[`geopotential_height_${level}hPa` as keyof typeof values] = each(() => height);
  }
  return { label: {} as PointSeries['label'], lat: 49.5, lon: -123.2, times, stepHours: 1, values };
}
const at = (hour: number) => Date.UTC(2026, 11, 1) + hour * 3_600_000;

describe('the wind over an edge', () => {
  const l = windLoad(weather(70, 270), [1400, 1800], 1000);

  it('carries snow over the side it blows to, and none over the other', () => {
    expect(carriedOver(l, 1, 0, 1600, at(0), at(100))).toBeGreaterThan(1000);
    expect(carriedOver(l, -1, 0, 1600, at(0), at(100))).toBe(0);
    const slant = carriedOver(l, Math.SQRT1_2, Math.SQRT1_2, 1600, at(0), at(100)) / carriedOver(l, 1, 0, 1600, at(0), at(100));
    expect(slant).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it('grows while it blows, stays after it, and is not there before it or on thin snow', () => {
    expect(corniceAt(l, 1, 0, 1600, 200, at(40))).toBe('none');
    expect(corniceAt(l, 1, 0, 1600, 200, at(66))).toBe('growing');
    expect(corniceAt(l, 1, 0, 1600, 200, at(200))).toBe('likely');
    expect(corniceAt(l, 1, 0, 1600, 20, at(66))).toBe('none');
    expect(corniceAt(l, 1, 0, 1600, NaN, at(66))).toBe('none');
    expect(corniceAt(l, -1, 0, 1600, 200, at(200))).toBe('none');
  });

  it('needs wind that lifts snow, and new snow to lift', () => {
    expect(carriedOver(windLoad(weather(20, 270), [1600], 1000), 1, 0, 1600, at(0), at(239))).toBe(0);
    expect(carriedOver(windLoad(weather(70, 270, 0), [1600], 1000), 1, 0, 1600, at(0), at(239))).toBe(0);
  });

  it('says the strongest wind that carried snow over it, and the new snow', () => {
    const later = corniceFacts(l, 1, 0, 1600, at(200), false), then = corniceFacts(l, 1, 0, 1600, at(50), true);
    expect(later.wind!.dir).toBeCloseTo(270, 0);
    expect(later.wind!.speed).toBeGreaterThan(40);
    expect(later.wind!.at.getTime()).toBeGreaterThanOrEqual(at(48));
    expect(later.newSnow).toBe(0);
    expect(then.newSnow).toBeGreaterThan(15);
  });
});
