// Area: weather
import { describe, expect, it } from 'vitest';
import { boxMean, breakdown, correctGrid, heightFactor, snowFactor, snowLine } from './correction';

describe('UV corrections', () => {
  it('adds 10% per 1,000 m above the model’s ground, and takes it off below, within limits', () => {
    expect(heightFactor(0)).toBe(1);
    expect(heightFactor(800)).toBeCloseTo(1.08);
    expect(heightFactor(-500)).toBeCloseTo(0.95);
    expect(heightFactor(9000)).toBe(1.4);
    expect(heightFactor(-9000)).toBe(0.8);
  });

  it('adds up to 25% with snow all around', () => {
    expect(snowFactor(0)).toBe(1);
    expect(snowFactor(0.5)).toBeCloseTo(1.125);
    expect(snowFactor(1)).toBeCloseTo(1.25);
  });

  it('finds the height that best splits white cells from bare ones', () => {
    expect(snowLine([200, 500, 900, 1300], [0, 0.02, 0.3, 0.8])).toBe(700);
    // One odd cell does not move the line.
    expect(snowLine([200, 400, 500, 600, 700, 900, 1300], [0, 0, 0.1, 0, 0, 0.3, 0.8])).toBe(800);
    expect(snowLine([200, 900], [0.2, 0.5])).toBe(-Infinity);
    expect(snowLine([200, 900], [0, 0])).toBe(Infinity);
    expect(snowLine([200, NaN], [NaN, 0.5])).toBeNull();
  });

  it('corrects a grid: a peak above the model’s ground and over the snow line gains, the valley loses', () => {
    // 5 × 5 cells 2.5 km across, UV 2 everywhere; a 2,000 m peak in the middle of 500 m ground.
    const nx = 5, ny = 5;
    const heights = Array.from({ length: 25 }, (_, i) => (i === 12 ? 2000 : 500));
    const depths = heights.map((h) => (h > 1000 ? 1 : 0));
    const g = correctGrid(new Array(25).fill(2), heights, depths, nx, ny, 2.5, 2.5);
    expect(g.line[12]).toBe(1250);
    expect(g.ground[12]).toBeCloseTo(560);
    expect(g.share[12]).toBeCloseTo(1 / 25);
    expect(g.uv[12]).toBeCloseTo(2 * (1 + 0.1 * 1.44) * (1 + 0.25 / 25));
    expect(g.uv[0]).toBeLessThan(2.01);
    // With no snow data, only the height counts.
    expect(correctGrid([2], [800], null, 1, 1, 13, 13).uv[0]).toBe(2);
  });

  it('multiplies the model’s value by each factor', () => {
    const b = breakdown(1.2, 800, 1);
    expect(b.total).toBeCloseTo(1.2 * 1.08 * 1.25);
    expect(breakdown(2, null, null).total).toBe(2);
  });

  it('smooths heights over a window, as a model’s ground is', () => {
    const g = [0, 0, 0, 0, 900, 0, 0, 0, 0];
    expect(boxMean(g, 3, 3, 1, 1)[4]).toBeCloseTo(100);
    expect(boxMean(g, 3, 3, 0, 0)[4]).toBe(900);
    expect(boxMean([NaN, 10], 2, 1, 1, 0)[0]).toBe(10);
  });
});
