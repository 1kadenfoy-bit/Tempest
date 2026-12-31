// Area: maps
import { describe, expect, it } from 'vitest';
import { roofPattern, roofPixels, roofSnow } from './roofs';

const WHITE = [244, 248, 251] as const;
const mean = (px: Uint8ClampedArray) => { let s = 0; for (let k = 0; k < px.length; k += 4) s += px[k]!; return s / (px.length / 4); };

describe('roofs on buildings', () => {
  it('are dry below the snow line, white above it, and in between at it', () => {
    expect(roofSnow(1000, 500, 150)).toBe(0);
    expect(roofSnow(1000, 1000, 150)).toBe(0.5);
    expect(roofSnow(1000, 1500, 150)).toBe(1);
  });
  it('claim no snow where no line or no ground is known', () => {
    expect(roofSnow(null, 500, 150)).toBe(0);
    expect(roofSnow(1000, null, 150)).toBe(0);
  });
  it('get whiter with more snow', () => {
    for (const kind of ['house', 'block', 'tower'] as const) {
      const [dry, some, full] = [0, 0.5, 1].map((s) => mean(roofPixels(kind, 'light', s, WHITE)));
      expect(some).toBeGreaterThan(dry!);
      expect(full).toBeGreaterThan(some!);
      expect(full).toBeGreaterThan(230);
    }
  });
  it('are of the same kinds as the walls', () => {
    expect(roofPattern(['get', 'height'], 'dark')).toEqual(['step', ['get', 'height'], 'roof-house-dark', 10, 'roof-block-dark', 30, 'roof-tower-dark']);
  });
});
