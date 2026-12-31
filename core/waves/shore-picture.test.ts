import { describe, expect, it } from 'vitest';
import { shorePicture, type ShoreAsk } from './shore-picture';

const N = 64;
const ask = (water: (i: number, j: number) => boolean): ShoreAsk => ({
  water: { width: N, height: N, km: 0.01, data: Uint8Array.from({ length: N * N }, (_, k) => (water(k % N, Math.floor(k / N)) ? 255 : 0)) },
  wash: 1, surf: 2, coarser: 4, cell: 40, waves: null,
});

describe('shorePicture', () => {
  it('keeps the water at the middle and leaves out another lake', () => {
    // Water in the western two thirds, a strip of land, and a lake in the east.
    const p = shorePicture(ask((i) => i < 40 || i > 50))!;
    const wet = (i: number, j: number) => p.data[(j * N + i) * 4];
    expect([wet(10, 10), wet(45, 10), wet(60, 10)]).toEqual([255, 0, 0]);
    expect([p.across, p.open[0], p.open[p.across - 1]]).toEqual([16, 1, 0]);
    expect(p.out.length).toBeGreaterThan(50);
    expect(p.out.every(([x]) => x < 40)).toBe(true);
    expect(p.bend).toBeNull();
  });
  it('is nothing on dry land', () => { expect(shorePicture(ask(() => false))).toBeNull(); });
});
