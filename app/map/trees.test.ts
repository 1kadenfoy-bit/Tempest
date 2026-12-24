// Area: maps
import { describe, expect, it } from 'vitest';
import { crownCover } from './trees';

describe("the forest's grain", () => {
  const cover = crownCover(), size = Math.sqrt(cover.length);

  it('leaves woods between the crowns: about half is covered', () => {
    const share = cover.reduce((s, a) => s + a, 0) / cover.length;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });

  it('joins up with itself: the step over the edge is like any other', () => {
    const step = (at: (k: number) => [number, number]) => Array.from({ length: size }, (_, k) => { const [a, b] = at(k); return Math.abs(cover[a]! - cover[b]!); }).reduce((s, d) => s + d, 0) / size;
    const inside = step((k) => [k * size + 100, k * size + 101]), across = step((k) => [k * size, k * size + size - 1]);
    expect(across).toBeLessThan(inside * 2);
  });
});
