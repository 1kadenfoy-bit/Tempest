import { describe, expect, it } from 'vitest';
import { groundIn, groundOf, scanTouches, withinCoverage, type CoverageTile } from './coverage';

const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }];

describe('where detailed ground surveys exist', () => {
  it('sorts the terrain’s sources: scans, coarser maps and the satellite', () => {
    expect(['cahrdem2', 'swissalti3d', 'usgs3dep13', 'glo30'].map(groundOf)).toEqual(['scan', 'scan', 'survey', 'satellite']);
  });

  // The survey map over the west half, a scan over the north-west quarter with a hole in it.
  const tile: CoverageTile = { extent: 4096, outlines: [
    { ground: 'scan', rings: [box(0, 0, 2048, 2048), box(900, 900, 1100, 1100).reverse()] },
    { ground: 'survey', rings: [box(0, 0, 2048, 4096)] },
  ] };

  it('gives the finest one at a spot', () => {
    expect(groundIn(tile, 0.1, 0.1)).toBe('scan');
    expect(groundIn(tile, 0.1, 0.9)).toBe('survey');
    expect(groundIn(tile, 0.9, 0.1)).toBe('satellite');
    expect(groundIn(tile, 1000 / 4096, 1000 / 4096)).toBe('survey');
  });

  it('says which closer terrain tiles hold a scan', () => {
    expect(scanTouches(tile, 0, 0, 1 / 8)).toBe(true);
    expect(scanTouches(tile, 3 / 8, 3 / 8, 1 / 4)).toBe(true);
    expect(scanTouches(tile, 5 / 8, 0, 1 / 8)).toBe(false);
    expect(scanTouches(tile, 0, 5 / 8, 1 / 8)).toBe(false);
  });

  it('finds the coverage tile a terrain tile is in', () => {
    // Zoom 14, over the Chief at Squamish.
    const at = withinCoverage(14, 2587, 5578);
    expect([at.x, at.y, at.size]).toEqual([323, 697, 1 / 8]);
    expect([at.u, at.v]).toEqual([3 / 8, 2 / 8]);
  });
});
