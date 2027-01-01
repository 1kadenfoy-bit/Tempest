// Area: weather
import { describe, expect, it } from 'vitest';
import { GROUND_HEIGHTS, humidityAt } from '../temperature/ground-profile';
import { PROFILE_LEVELS } from '../vocabulary';
import { GROUND_LEVELS, WIND_AT, levelsOver, windLevel } from './near-ground';

describe('the levels of a model without pressure levels (Kaden, Jan 1 2027: HRDPS West like the other models)', () => {
  it('are as many as the pressure levels, going up', () => {
    expect(GROUND_LEVELS).toHaveLength(PROFILE_LEVELS.length);
    expect(GROUND_HEIGHTS).toHaveLength(PROFILE_LEVELS.length);
    for (const g of [GROUND_LEVELS, GROUND_HEIGHTS]) expect([...g].sort((a, b) => a - b)).toEqual(g);
  });

  it('take the highest published wind that is not above the place', () => {
    expect([-500, 0, 39, 40, 79, 80, 119, 120, 3000].map((z) => WIND_AT[windLevel(z)])).toEqual([10, 10, 10, 40, 40, 80, 80, 120, 120]);
  });

  it.each([0, 37, 600, 1234, 2950, 4300])('hold the place\'s own ground and its winds\' heights, over %s m', (ground) => {
    const at = levelsOver(ground, GROUND_HEIGHTS);
    expect(at).toHaveLength(GROUND_HEIGHTS.length);
    expect(new Set(at).size).toBe(at.length);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const h of [0, 40, 80, 120]) expect(at).toContain(ground + h);
  });

  it('keep the same water in the air at another temperature', () => {
    expect(humidityAt(80, 5, 5)).toBeCloseTo(80, 5);
    expect(humidityAt(80, 5, 7)).toBeCloseTo(69.7, 0);
    expect(humidityAt(95, 5, 2)).toBe(100);
  });
});
