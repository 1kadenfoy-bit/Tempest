import { describe, expect, it } from 'vitest';
import { latOf, lonOf, mercX, mercY } from './mercator';

describe('mercator', () => {
  it('puts the 180° line, Greenwich and the equator where the map does', () => {
    expect(mercX(-180)).toBe(0);
    expect(mercX(0)).toBe(0.5);
    expect(mercY(0)).toBeCloseTo(0.5, 12);
  });
  it('goes there and back', () => {
    for (const [lon, lat] of [[-123.1, 49.3], [7.75, 46.02], [179.9, -45], [-70, 80]] as const) {
      expect(lonOf(mercX(lon))).toBeCloseTo(lon, 9);
      expect(latOf(mercY(lat))).toBeCloseTo(lat, 9);
    }
  });
  it('matches the copies it replaced, to the bit', () => {
    const oldY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
    const oldLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
    for (const v of [49.3, -12.5, 84.9]) expect(mercY(v)).toBe(oldY(v));
    for (const v of [0.1, 0.33, 0.9]) expect(latOf(v)).toBe(oldLat(v));
  });
});
