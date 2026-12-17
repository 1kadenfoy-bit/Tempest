import { describe, expect, it } from 'vitest';
import { precipType, shareFromWetBulb, snowShare, typeFromShare } from './type';

describe('precipitation type', () => {
  it('splits by the snow share of the step', () => {
    expect(precipType(2, 0)).toBe('rain');
    expect(precipType(2, 0.3)).toBe('rain');
    expect(precipType(2, 1)).toBe('mixed');
    expect(precipType(2, 1.7)).toBe('snow');
    expect(precipType(2, 2)).toBe('snow');
  });
  it('never divides by zero', () => {
    expect(snowShare(0, 0)).toBe(0);
    expect(snowShare(0.5, 0.9)).toBe(1);
  });
  it('types by wet-bulb at the ground, with the snow line mid-band', () => {
    expect(typeFromShare(shareFromWetBulb(-1))).toBe('snow');
    // Kaden, Dec 15 2026 (Round 9): the snow line moved from wet-bulb 0.5 °C to 1.0 °C (Sims & Liu 2015; Jennings et al. 2018).
    expect(typeFromShare(shareFromWetBulb(1))).toBe('mixed');
    expect(shareFromWetBulb(1)).toBeCloseTo(0.5);
    expect(shareFromWetBulb(0.5)).toBe(1);
    expect(typeFromShare(shareFromWetBulb(2))).toBe('rain');
  });
});
