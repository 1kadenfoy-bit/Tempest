import { describe, expect, it } from 'vitest';
import { inRing } from './ring';

describe('inRing', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  it('finds points inside and outside', () => {
    expect(inRing(square, 5, 5)).toBe(true);
    expect(inRing(square, 11, 5)).toBe(false);
    expect(inRing(square, -1, -1)).toBe(false);
  });
  it('handles a ring with a notch', () => {
    const u = [[0, 0], [9, 0], [9, 9], [6, 9], [6, 3], [3, 3], [3, 9], [0, 9]];
    expect(inRing(u, 4.5, 6)).toBe(false);
    expect(inRing(u, 1, 6)).toBe(true);
  });
});
