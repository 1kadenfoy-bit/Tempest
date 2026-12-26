// Area: maps
import { describe, expect, it } from 'vitest';
import { footOf, topOf, type GroundSquare } from './slope-ends';

const SIDE = 201, CELL = 60, MID = 100;
/** Heights from a formula in metres east and north of the place. */
const square = (f: (x: number, y: number) => number): GroundSquare => {
  const data = new Float32Array(SIDE * SIDE);
  for (let r = 0; r < SIDE; r++) for (let c = 0; c < SIDE; c++) data[r * SIDE + c] = f((c - MID) * CELL, (MID - r) * CELL);
  return { side: SIDE, cellM: CELL, data };
};
const hill = (x: number, y: number, cx: number, cy: number, h: number, slope = 0.4) => Math.max(0, h - slope * Math.hypot(x - cx, y - cy));
const placed = (e: ReturnType<typeof topOf>) => (e && e !== 'here' ? { x: (e.x - MID) * CELL, y: (MID - e.y) * CELL } : e);

describe('the ends of the slope a place stands on (Kaden, Dec 26 2026)', () => {
  // A top 1.2 km east, 400 m high; a much higher one behind it.
  const two = (x: number, y: number) => Math.max(hill(x, y, 1200, 0, 700), hill(x, y, 4200, 0, 1500), 0.02 * (x + 6000));

  it('goes up to the top over the place, not on to a higher one', () => {
    expect(placed(topOf(square(two)))).toEqual({ x: 1200, y: 0 });
  });
  it('stays on a top, though a higher one stands near', () => {
    expect(topOf(square((x, y) => two(x + 1200, y)))).toBe('here');
    expect(topOf(square((x, y) => two(x + 1080, y)))).toBe('here');
  });
  it('passes a bump on the slope, but not one with a name on the map', () => {
    // 18 m of dip behind it.
    const bump = square((x, y) => Math.max(hill(x, y, 3000, 0, 1560), hill(x, y, 600, 0, 660, 0.3)));
    expect(placed(topOf(bump))).toEqual({ x: 3000, y: 0 });
    expect(placed(topOf(bump, (x) => x === MID + 10))).toEqual({ x: 600, y: 0 });
  });
  it('finds none on a plain', () => {
    expect(topOf(square((x) => 0.01 * x + 100))).toBeNull();
  });
  it('finds none in a city with a low hill some kilometres off', () => {
    expect(topOf(square((x, y) => hill(x, y, 4800, 0, 130, 0.1)))).toBeNull();
  });
  // A stream runs south in a valley 900 m west; the ground falls on towards the south.
  const valley = (x: number, y: number) => 500 + 0.4 * Math.abs(x + 900) + 0.03 * y;
  it('goes down to the stream under the place, not on down the valley', () => {
    const foot = placed(footOf(square(valley)));
    expect(foot).toMatchObject({ x: -900 });
    expect(Math.abs((foot as { y: number }).y)).toBeLessThan(200);
  });
  it('stays in a valley, though lower ground lies near', () => {
    expect(footOf(square((x, y) => valley(x - 900, y)))).toBe('here');
  });
});
