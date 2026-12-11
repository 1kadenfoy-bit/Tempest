import { describe, expect, it } from 'vitest';
import { answerShadowAsk, SHADOW_RGB, shadowMask, shrinkMax } from './shadow-mask';

/** A flat plain with one tall ridge three cells wide at column `at`, 400 m high. */
function ridge(width = 60, height = 20, at = 20) {
  const g = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = at - 1; x <= at + 1; x++) g[y * width + x] = 400;
  return { g, width, height };
}

describe('shadow mask', () => {
  it('puts the shadow on the far side of a ridge from the sun (sun in the east: shadow to the west)', () => {
    const { g, width, height } = ridge();
    const m = shadowMask(g, width, height, { cellM: 20, azimuth: 90, altitude: 20 });
    const row = 10;
    expect(m[row * width + 17]!).toBeGreaterThan(200); // just west of the ridge: shaded
    expect(m[row * width + 30]!).toBe(0); // east of the ridge: lit
  });

  it('casts a longer shadow when the sun is lower', () => {
    const { g, width, height } = ridge(120, 10, 100);
    const shaded = (alt: number) => shadowMask(g, width, height, { cellM: 20, azimuth: 90, altitude: alt }).slice(5 * width, 6 * width).filter((v) => v > 128).length;
    expect(shaded(10)).toBeGreaterThan(shaded(40));
  });

  it('leaves flat ground lit', () => {
    const m = shadowMask(new Float32Array(30 * 30), 30, 30, { cellM: 20, azimuth: 200, altitude: 15 });
    expect(Math.max(...m)).toBe(0);
  });

  it('shrinks a grid keeping each block\'s highest cell', () => {
    const g = Float32Array.from([1, 2, 3, 9, 5, 6, 7, 8, 1, 1, 1, 1, 1, 1, 1, 1]);
    const s = shrinkMax(g, 4, 4, 2);
    expect(s.width).toBe(2);
    expect(Array.from(s.data)).toEqual([6, 9, 1, 1]);
  });

  // Performance task 3 (Dec 11): the worker's picture is the mask the page drew before, cell for cell.
  it('the worker\'s picture is the shadow colour at the mask\'s depth, as the page drew it', () => {
    const { g, width, height } = ridge(80, 30, 40);
    const opts = { cellM: 25, azimuth: 120, altitude: 12 };
    const a = answerShadowAsk({ seq: 1, gridId: 1, grid: { data: g, width, height }, opts }, { current: null });
    const mask = shadowMask(g, width, height, opts);
    // What shadows.ts did before, into the canvas it then turned into a PNG.
    const before = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < mask.length; i++) { before[i * 4] = 52; before[i * 4 + 1] = 66; before[i * 4 + 2] = 128; before[i * 4 + 3] = mask[i]!; }
    expect(SHADOW_RGB).toEqual([52, 66, 128]);
    expect(a.width).toBe(width);
    expect(a.height).toBe(height);
    expect(Array.from(a.rgba!)).toEqual(Array.from(before));
  });

  it('keeps the grid, so the sun moving sends only the sun; asks again for a grid it does not hold', () => {
    const { g, width, height } = ridge();
    const kept = { current: null };
    answerShadowAsk({ seq: 1, gridId: 7, grid: { data: g, width, height }, opts: { cellM: 20, azimuth: 90, altitude: 20 } }, kept);
    const again = answerShadowAsk({ seq: 2, gridId: 7, opts: { cellM: 20, azimuth: 100, altitude: 18 } }, kept);
    expect(Array.from(again.rgba!.filter((_, i) => i % 4 === 3))).toEqual(Array.from(shadowMask(g, width, height, { cellM: 20, azimuth: 100, altitude: 18 })));
    expect(answerShadowAsk({ seq: 3, gridId: 8, opts: { cellM: 20, azimuth: 100, altitude: 18 } }, kept).missing).toBe(true);
  });
});
