import { describe, expect, it } from 'vitest';
import { blurWeights } from './glow';

describe('the glow’s blur (Performance fix 1)', () => {
  it('is a Gaussian whose weights add up to one', () => {
    for (const sigma of [0.8, 2.25, 3.4, 7]) {
      const w = blurWeights(sigma);
      expect(w[0]! + 2 * w.slice(1).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      // Three sigmas each side.
      expect(w.length - 1).toBe(Math.ceil(3 * sigma));
      for (let k = 1; k < w.length; k++) expect(w[k]! / w[0]!).toBeCloseTo(Math.exp(-(k * k) / (2 * sigma * sigma)), 10);
    }
  });
});
