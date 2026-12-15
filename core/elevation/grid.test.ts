import { describe, expect, it } from 'vitest';
import { gridHeights } from './grid';

describe('gridHeights', () => {
  it('spans the valley floor to the peaks and finds the pin’s row', () => {
    const g = gridHeights(1470, 850, 1650);
    expect(g.heights[0]).toBe(250);
    expect(g.heights[11]).toBe(2900);
    expect(g.heights[g.pinRow]! - 1470).toBeLessThanOrEqual(130);
  });
  it('reaches a pin above the usual peaks', () => {
    const g = gridHeights(3500, 600, 1400);
    expect(g.heights[11]).toBe(3700);
    expect(Math.abs(g.heights[g.pinRow]! - 3500)).toBeLessThan(200);
  });
});
