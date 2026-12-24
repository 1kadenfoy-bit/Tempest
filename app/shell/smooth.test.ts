// Area: interface
import { describe, expect, it } from 'vitest';
import { smoothLine } from './smooth';

/** The height of the drawn curves at many places. */
function drawn(points: { x: number; y: number }[]) {
  const ys: number[] = [];
  let at = [0, 0];
  const path = {
    moveTo: (x: number, y: number) => { at = [x, y]; ys.push(y); },
    bezierCurveTo: (_x1: number, y1: number, _x2: number, y2: number, x: number, y: number) => {
      for (let t = 0.05; t <= 1; t += 0.05) ys.push((1 - t) ** 3 * at[1]! + 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3 * y);
      at = [x, y];
    },
  };
  smoothLine(path as unknown as Path2D, points);
  return { ys, at };
}

describe('a rounded line', () => {
  it('never goes past the values it joins', () => {
    const { ys, at } = drawn([{ x: 0, y: 100 }, { x: 10, y: 20 }, { x: 20, y: 20 }, { x: 30, y: 80 }, { x: 40, y: 10 }]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(Math.max(...ys)).toBeLessThanOrEqual(100 + 1e-9);
    expect(at).toEqual([40, 10]);
  });
  it('stays level between two equal values', () => {
    const { ys } = drawn([{ x: 0, y: 5 }, { x: 10, y: 40 }, { x: 20, y: 40 }, { x: 30, y: 5 }]);
    expect(Math.max(...ys)).toBeCloseTo(40);
  });
});
