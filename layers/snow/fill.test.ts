// Area: weather
import { describe, expect, it } from 'vitest';
import { snowDrawField, snowRenderStyle } from './fill';

const field = (depth: number[], change: number[]) => ({ bbox: [0, 0, 1, 1] as const, nx: depth.length, ny: 1, depth: Float32Array.from(depth), change: Float32Array.from(change) });

describe('the snow handed to the renderer', () => {
  it('covers squares by how much lies there, so the edge can fade between them', () => {
    const { data } = snowDrawField(field([0, 1, 50, NaN], [0, 0, 0, NaN]), 'depth', 'k');
    expect([data[1], data[3], data[5], data[7]]).toEqual([0, 0.5, 1, 0]);
    expect(data[4]! / data[5]!).toBeCloseTo(Math.sqrt(50), 4);
  });
  it('shows a change as its place between the most lost and the most gained, melted snow too', () => {
    const max = snowRenderStyle('change').max, { data } = snowDrawField(field([50, 50, 50, 0, 0], [0, 10, -10, -8, 0]), 'change', 'k');
    const at = (i: number) => data[i * 2]! / data[i * 2 + 1]!;
    expect(at(0)).toBeCloseTo(max / 2, 4);
    expect(at(1)).toBeGreaterThan(at(0));
    expect(at(2)).toBeLessThan(at(0));
    expect(at(3)).toBeLessThan(at(0));
    expect(data[9]).toBe(0);
  });
});
