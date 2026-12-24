// Area: effects
import { describe, expect, it } from 'vitest';
import { eyeOf, treeModel } from './tree-layer';

describe('tree layer', () => {
  it('finds where the camera stands from its matrix', () => {
    // A camera at (2, 3, 5) looking straight down: x and y are offsets, and the depth below it is w.
    const columns = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, -2, -3, 0, 5];
    eyeOf(columns).forEach((v, i) => expect(v).toBeCloseTo([2, 3, 5][i]!));
  });

  it('builds a tree no wider or taller than one, with a trunk of its own', () => {
    const m = treeModel(6, [[0.1, 1, 1]], true);
    expect(m.length).toBe((6 * 3 + 6 * 6) * 8);
    for (let i = 0; i < m.length; i += 8) {
      expect(Math.hypot(m[i]!, m[i + 1]!)).toBeLessThanOrEqual(1.0001);
      expect(m[i + 2]).toBeLessThanOrEqual(1);
      expect(Math.hypot(m[i + 4]!, m[i + 5]!, m[i + 6]!)).toBeCloseTo(1);
    }
  });
});
