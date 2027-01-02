import { describe, expect, it } from 'vitest';
import { flatGround, bandsAt } from './bands';
import { flatHeights, gridHeights } from './grid';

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

// Halifax had a "Peak" at 1,700 m and Toronto one at 2,500 m, from the Rockies' treeline (Jan 1, 2027).
describe('where there are no mountains', () => {
  it('takes the real ground around only where nothing reaches the treeline', () => {
    const halifax = { low: 0, high: 180 };
    expect(flatGround(bandsAt(44.65, -63.57), halifax)).toEqual(halifax);
    expect(flatGround(bandsAt(50.06, -122.96), { low: 400, high: 2850 })).toBeNull();
    expect(flatGround(bandsAt(44.65, -63.57), null)).toBeNull();
  });
  it('compares the highest ground, the lowest and the pin, and nothing on level land', () => {
    expect(flatHeights(3, 0, 180)).toEqual({ heights: [180, 90, 3], pinRow: 2 });
    expect(flatHeights(70, 0, 180)).toEqual({ heights: [180, 70, 0], pinRow: 1 });
    expect(flatHeights(200, 0, 180)).toEqual({ heights: [200, 100, 0], pinRow: 0 });
    expect(flatHeights(520, 500, 560)).toBeNull();
  });
});
