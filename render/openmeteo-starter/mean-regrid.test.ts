import { describe, expect, it } from 'vitest';
import { regridNative } from './index';
import { cellCentres, coveringRanges } from './om-reader';

describe('coarse grids zoomed out (globe task 8)', () => {
  const model = 'cmc_gem_gdps_15km';
  const bbox: [number, number, number, number] = [-130, 40, -110, 60];
  const ranges = coveringRanges(model, bbox);
  const cells = cellCentres(model, ranges);

  it('makes each coarse cell the mean of the model cells inside it', () => {
    // A checkerboard of the model's own cells, 0 and 10: any one cell reads 0 or 10, the mean of many 5.
    const values = Float32Array.from(cells, (_, i) => (i % 2 === 0 ? 0 : 10));
    const box = { model, ranges, values: { v: values } };
    const mean = regridNative(box, 'v', bbox, 20, 20, true);
    for (const x of mean) expect(Math.abs(x - 5)).toBeLessThan(1.5);
    // Picking the nearest cells instead speckles.
    const picked = regridNative(box, 'v', bbox, 20, 20, false);
    expect(Math.max(...picked) - Math.min(...picked)).toBeGreaterThan(5);
  });

  it('leaves cells off the model’s values missing when asked', () => {
    const values = Float32Array.from(cells, () => NaN);
    const out = regridNative({ model, ranges, values: { v: values } }, 'v', bbox, 4, 4, true, NaN);
    expect([...out].every((x) => Number.isNaN(x))).toBe(true);
    expect([...regridNative({ model, ranges, values: { v: values } }, 'v', bbox, 4, 4, true)].every((x) => x === 0)).toBe(true);
  });
});
