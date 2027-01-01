// Area: data
import { LruBlockCache } from '@openmeteo/file-reader';
import { expect, it } from 'vitest';
import { groundFileUrl, latestUrl, stepFileUrl } from '../../adapters/openmeteo-maps/run-metadata';
import { BLOCK, fill, nearestOf, planFor, spansIn } from './icon-cells';

const grid = { nx: 1215, ny: 746, latMin: 43.18, lonMin: -3.94, dx: 0.02, dy: 0.02 };

it('reads ICON\'s files under their new names, and every other model\'s under its own', () => {
  const run = new Date('2027-01-01T00:00:00Z'), t = new Date('2027-01-01T18:00:00Z');
  expect(latestUrl('dwd_icon')).toMatch(/data_spatial\/dwd_icon_global_native\/latest\.json$/);
  expect(stepFileUrl('dwd_icon_d2', run, t)).toMatch(/dwd_icon_d2_native\/2027\/01\/01\/0000Z\/2027-01-01T1800\.om$/);
  expect(groundFileUrl('dwd_icon_eu')).toMatch(/data\/dwd_icon_eu_native\/static\/HSURF\.om$/);
  expect(stepFileUrl('cmc_gem_hrdps', run, t)).toContain('/cmc_gem_hrdps/');
});

it('reads only the blocks that touch the box, neighbours in one piece', () => {
  // Five blocks side by side, a degree wide each, and one far away.
  const outline = [0, 1, 2, 3, 4].flatMap((k) => [700 + k * 100, 4600, 800 + k * 100, 4700]).concat([0, 0, 100, 100]);
  const cells = 6 * BLOCK - 10;
  expect(spansIn(outline, cells, [8.5, 46.2, 9.5, 46.4])).toEqual([{ start: BLOCK, end: 3 * BLOCK }]);
  expect(spansIn(outline, cells, [0.2, 0.2, 0.4, 0.4])).toEqual([{ start: 5 * BLOCK, end: cells }]);
  expect(spansIn(outline, cells, [50, 50, 51, 51])).toEqual([]);
});

it('gives each place the value of the nearest triangle, and none past the model\'s edge', () => {
  // Triangles strewn unevenly over the western half of a box near Zermatt.
  const lats: number[] = [], lons: number[] = [], rows = { start: 140, end: 160 }, cols = { start: 580, end: 620 };
  let seed = 1;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 500; k++) { lats.push(grid.latMin + (rows.start + next() * 20) * grid.dy); lons.push(grid.lonMin + (cols.start + next() * 20) * grid.dx); }
  const from = nearestOf(lats, lons, grid, rows, cols);
  const narrow = (lat: number) => Math.cos((lat * Math.PI) / 180);
  for (let j = 2; j < 18; j++) for (let i = 2; i < 17; i++) {
    const lat = grid.latMin + (rows.start + j) * grid.dy, lon = grid.lonMin + (cols.start + i) * grid.dx;
    const away = (k: number) => Math.hypot((lons[k]! - lon) * narrow(lat), lats[k]! - lat);
    const least = Math.min(...lats.map((_, k) => away(k)));
    // Within a fifth of a cell of the nearest there is: the ring searched ends at whole cells.
    expect(away(from[j * 40 + i]!)).toBeLessThan(least + grid.dy / 5);
  }
  expect(from[10 * 40 + 35]).toBe(-1);
  expect(Array.from(fill(Float32Array.from([5, 7]), Int32Array.from([1, -1, 0])))).toEqual([7, NaN, 5]);
});

it('leaves files with rows and columns alone, and refuses a mesh of another size', async () => {
  const open = () => Promise.reject(new Error('not asked')), cache = new LruBlockCache(1024, 1), box = [{ start: 0, end: 2 }, { start: 0, end: 2 }];
  const at = 'https://openmeteo.s3.amazonaws.com/data_spatial/';
  expect(planFor(`${at}cmc_gem_hrdps/x.om`, [1290, 2540], grid, box, open, cache)).toBeNull();
  expect(planFor(`${at}dwd_icon_d2_native/x.om`, [746, 1215], grid, box, open, cache)).toBeNull();
  await expect(planFor(`${at}dwd_icon_d2_native/x.om`, [1, 500_000], grid, box, open, cache)).rejects.toThrow('500000 cells, not 542040');
});
