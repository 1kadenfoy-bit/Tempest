// Area: maps
import { describe, expect, it } from 'vitest';
import { drawsIn3d, leanAt, LeanKeeper, MAX_LEAN } from './three-d';

describe('always in 3D (Kaden, Dec 23 2026)', () => {
  it('is flat only on a machine that draws without a graphics chip, unless the address asks', () => {
    expect(drawsIn3d('', 'Apple GPU')).toBe(true);
    // A browser that keeps the chip's name to itself has one.
    expect(drawsIn3d('', '')).toBe(true);
    expect(drawsIn3d('', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)')).toBe(false);
    expect(drawsIn3d('?insets=47,34&3d', 'llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
  });

  it('looks straight down on a continent and along the mountains close in, with no jump on the way', () => {
    expect(leanAt(3)).toBe(0);
    expect(leanAt(12)).toBeGreaterThan(70);
    for (let z = 2; z < 18; z += 0.1) {
      expect(leanAt(z)).toBeLessThanOrEqual(MAX_LEAN);
      expect(Math.abs(leanAt(z + 0.1) - leanAt(z))).toBeLessThan(2);
    }
  });
});

describe('the lean while the map zooms', () => {
  it('follows the zoom by itself', () => {
    const k = new LeanKeeper();
    const first = k.next(12, leanAt(12));
    expect(first).toBeCloseTo(leanAt(12));
    expect(k.next(9, first)).toBeCloseTo(leanAt(9));
    expect(k.next(12, k.next(9, first))).toBeCloseTo(leanAt(12));
  });

  it('keeps the share two fingers gave it', () => {
    const k = new LeanKeeper();
    k.next(12, leanAt(12));
    const half = k.next(12, leanAt(12) / 2);
    expect(half).toBeCloseTo(leanAt(12) / 2);
    expect(k.next(10, half)).toBeCloseTo(leanAt(10) / 2);
  });

  it('stays flat once looking straight down, and never leans past the most', () => {
    const k = new LeanKeeper();
    k.next(12, leanAt(12));
    expect(k.next(14, k.next(12, 0))).toBe(0);
    expect(k.next(12, 89)).toBeLessThanOrEqual(MAX_LEAN);
  });
});
