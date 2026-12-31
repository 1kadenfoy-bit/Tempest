// Area: weather
import { describe, expect, it } from 'vitest';
import { crestsOver } from './crests';
import { shoreField } from './shore';

const N = 96, CELL = 10, water = (land: (i: number, j: number) => boolean) => Uint8Array.from({ length: N * N }, (_, k) => (land(k % N, Math.floor(k / N)) ? 0 : 1));

// Kaden, Dec 27 2026: "waves should have a shore effect. They look really weird when close to objects and shores."
describe('what the shore does to the waves', () => {
  const east = { e: 1, s: 0, long: 60 };
  const at = (f: NonNullable<ReturnType<typeof shoreField>>, i: number, j: number, c: number) => f.data[(j * N + i) * 4 + c]!;

  it('leaves the open sea alone', () => {
    expect(shoreField(water(() => false), N, CELL, [east])).toBeNull();
    const f = shoreField(water((i) => i > 90), N, CELL, [east])!;
    expect(Math.abs(at(f, 30, 48, 0))).toBeLessThan(1); expect(at(f, 30, 48, 2)).toBeCloseTo(1, 1);
  });
  it('calms the water behind an island, and bends the waves round it', () => {
    const f = shoreField(water((i, j) => Math.hypot(i - 40, j - 48) < 12), N, CELL, [east])!;
    expect(at(f, 24, 48, 2), 'before it').toBeGreaterThan(0.95);
    expect(at(f, 55, 48, 2), 'behind it').toBeLessThan(0.35);
    expect(at(f, 92, 48, 2), 'coming back further on').toBeGreaterThan(at(f, 55, 48, 2) + 0.15);
    expect(at(f, 55, 48, 0), 'the way round is longer').toBeGreaterThan(20);
    // Behind it, above the middle, they run down towards the middle.
    expect(at(f, 58, 46, 0)).toBeGreaterThan(at(f, 58, 40, 0) + 5);
  });
  it('turns waves that come in at a slant to meet the shore', () => {
    const a = Math.PI / 4, f = shoreField(water((_, j) => j > 80), N, CELL, [{ e: Math.cos(a), s: Math.sin(a), long: 60 }])!;
    const way = (j: number) => { const de = (at(f, 61, j, 0) - at(f, 59, j, 0)) / (2 * CELL), ds = (at(f, 60, j + 1, 0) - at(f, 60, j - 1, 0)) / (2 * CELL); return (Math.atan2(Math.sin(a) + ds, Math.cos(a) + de) * 180) / Math.PI; };
    expect(way(30)).toBeCloseTo(45, 0);
    expect(way(78), '90 is straight in').toBeGreaterThan(62);
  });
  it('starts a lake’s waves at the shore the wind comes over', () => {
    const f = shoreField(water((i, j) => i < 10 || i > 85 || j < 10 || j > 85), N, CELL, [east])!;
    expect(at(f, 12, 48, 2)).toBeLessThan(0.4); expect(at(f, 80, 48, 2)).toBeGreaterThan(0.8);
    expect(Math.abs(at(f, 60, 48, 0) - at(f, 50, 48, 0)), 'and straight on over the middle').toBeLessThan(10);
  });
  it('from a distance: crests turn to the shore, start small behind land and stop before it', () => {
    const px = 1 / (512 * 2 ** 7), sea = { h: 3, t: 8, e: 0.707, n: 0.707 }, shore = 0.155, over = (land: (x: number) => boolean) => crestsOver([0.15, 0.34, 0.16, 0.36], 7, (x) => (land(x) ? null : sea));
    const into = over((x) => x > shore), near = into.filter((c) => shore - c.x < 18 * px), open = into.filter((c) => shore - c.x > 40 * px);
    expect(near.length).toBeGreaterThan(3); expect(open.length).toBeGreaterThan(3);
    expect(open.every((c) => Math.abs(c.dx - 0.707) < 0.01 && c.left === 1 && c.room === 1)).toBe(true);
    expect(near.every((c) => c.dx > 0.8)).toBe(true);
    expect(Math.min(...near.map((c) => c.room))).toBeLessThan(1);
    expect(over((x) => x < shore).filter((c) => c.x - shore < 18 * px).every((c) => c.left < 0.6)).toBe(true);
  });
});
