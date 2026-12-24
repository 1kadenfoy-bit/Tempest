import { describe, expect, it } from 'vitest';
import { barsFor, binForSpan, timeBins } from './bins';

const H = 3_600_000;
describe('timeBins', () => {
  it('starts bars on the day boundary and puts each hour in the bar it ends in', () => {
    const start = new Date('2026-12-15T08:30:00Z');
    const end = new Date(start.getTime() + 12 * H);
    const times = Array.from({ length: 24 }, (_, k) => new Date(Date.UTC(2026, 11, 15, k)));
    const bins = timeBins(times, start, end, 3, 'UTC');
    expect(bins[0]!.start.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(bins.map((b) => b.idx.length)).toEqual([3, 3, 3, 3, 3]);
    expect(bins[0]!.idx).toEqual([7, 8, 9]);
  });
  it('fits 16 bars on a phone and picks the nearest bar size for a span', () => {
    // The chart is 334 px wide on a 390 px phone since the new look (Kaden, Dec 23 2026: the mockup's scheme); it was 358.
    expect(barsFor(334)).toBe(16);
    expect(binForSpan(48, 16)).toBe(3);
    expect(binForSpan(24, 16)).toBe(1);
    expect(binForSpan(168, 16)).toBe(6);
  });
});
