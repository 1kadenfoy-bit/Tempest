// Area: maps
import { describe, expect, it } from 'vitest';
import { lowestHighest, railFor, railHeight, railMarks, railShare } from './height-rail';

describe('the height ruler', () => {
  it('runs from the lowest to the highest ground around, in whole hundreds', () => {
    expect(railFor(1316, 212, 2084)).toEqual({ low: 200, high: 2100 });
  });

  it('always holds the pin, and spans 500 m on flat ground', () => {
    expect(railFor(2, 0, 9)).toEqual({ low: 0, high: 500 });
    expect(railFor(2319, 600, 2290)).toEqual({ low: 600, high: 2400 });
  });

  it('stops at sea level', () => {
    expect(railFor(-3, -12, 40)).toEqual({ low: 0, high: 500 });
  });

  it('gives the height under a finger in whole steps, never off its ends', () => {
    const r = { low: 200, high: 2100 };
    expect(railHeight(r, 0.5, 10)).toBe(1150);
    expect(railHeight(r, 1.3, 10)).toBe(2100);
    expect(railHeight(r, -1, 10)).toBe(200);
    expect(railShare(r, 1150)).toBeCloseTo(0.5);
    expect(railShare(r, 3000)).toBe(1);
  });

  it('marks round heights between its ends, a handful of them', () => {
    expect(railMarks({ low: 200, high: 2100 })).toEqual([500, 1000, 1500, 2000]);
    expect(railMarks({ low: 0, high: 500 })).toEqual([100, 200, 300, 400]);
    expect(railMarks({ low: 1000, high: 4800 })).toEqual([2000, 3000, 4000]);
  });
});

describe('the lowest and highest ground in a box', () => {
  const grid = { width: 3, height: 2, data: [5, 9, 1, 7, 3, 8] };
  it('reads only the box', () => {
    expect(lowestHighest(grid, { x0: 0, y0: 0, x1: 1, y1: 1 })).toEqual([3, 9]);
  });
  it('stays on the grid', () => {
    expect(lowestHighest(grid, { x0: -4, y0: -4, x1: 9, y1: 9 })).toEqual([1, 9]);
  });
});
