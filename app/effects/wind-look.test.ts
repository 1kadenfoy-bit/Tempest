import { describe, expect, it } from 'vitest';
import { STEADY_FROM, clearanceAt, paceAt } from './wind-look';

// Changed Dec 24, 2026 (Kaden: "wind speed seems to change to much when you zoom in and out ... shouldn't be super
// noticeable at close zooms"): the streaks no longer go 1.5 times faster, and wider, with every zoom level.
describe('paceAt', () => {
  it('is the same at every close zoom', () => {
    for (const z of [STEADY_FROM, 12, 14, 16, 18, 22]) expect(paceAt(z)).toBe(1);
  });
  it('eases down a little further out, never to a stop, with no sudden change', () => {
    expect(paceAt(2)).toBeCloseTo(0.7);
    for (let z = 2; z < 13; z += 0.5) {
      const step = paceAt(z + 0.5) / paceAt(z);
      expect(step).toBeGreaterThanOrEqual(1);
      expect(step).toBeLessThan(1.05);
    }
  });
});

describe('clearanceAt', () => {
  it('keeps the streaks low close in and clear of the ground far out', () => {
    expect(clearanceAt(0.5)).toBe(20);
    expect(clearanceAt(12)).toBeCloseTo(96);
    expect(clearanceAt(5000)).toBe(400);
  });
});
