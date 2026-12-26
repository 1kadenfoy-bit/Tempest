// Area: maps
import { describe, expect, it } from 'vitest';
import { sameLines } from './snow';

describe('snow lines that draw the same snow', () => {
  const grid = (...m: number[]) => ({ lines: Float32Array.from(m) });
  it('are those within a few metres of each other, everywhere', () => {
    expect(sameLines(grid(1100, 1200, NaN), grid(1104, 1195, NaN))).toBe(true);
    expect(sameLines(grid(1100, 1200), grid(1100, 1215))).toBe(false);
  });
  it('are not those with a line where the other has none, or of another size', () => {
    expect(sameLines(grid(1100, NaN), grid(1100, 900))).toBe(false);
    expect(sameLines(grid(1100, 900), grid(1100, NaN))).toBe(false);
    expect(sameLines(grid(1100), grid(1100, 900))).toBe(false);
  });
});
