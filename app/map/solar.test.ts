import { describe, expect, it } from 'vitest';
import { nightAmount, nightGrid, sunPosition } from './solar';

const W = 360, H = 360;
/** The grid cell holding a place (rows in Web Mercator, as the grid is laid). */
function cell(lat: number, lng: number): number {
  const x = Math.floor(((lng + 180) / 360) * W);
  const s = Math.sin((lat * Math.PI) / 180);
  const y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * H);
  return y * W + x;
}

describe('night over the whole world', () => {
  // Dec 4, 2026, 20:00 UTC: noon in Vancouver's winter, night over Asia and Australia's dawn.
  const t = new Date('2026-12-04T20:00:00Z');
  const grid = nightGrid(t, W, H);

  it('is day in Vancouver and full night in Beijing at the same moment', () => {
    expect(grid[cell(49.28, -123.12)]).toBe(0);
    expect(grid[cell(39.9, 116.4)]).toBe(255);
  });

  it('matches the sun worked out for each place, cell by cell', () => {
    for (const [lat, lng] of [[49.28, -123.12], [46.02, 7.75], [-33.9, 151.2], [0, 0], [64.1, -21.9], [-54.8, -68.3]] as const) {
      const v = grid[cell(lat, lng)]!;
      // A cell is a degree across: the sun's height moves up to a degree within it.
      const lo = nightAmount(sunPosition(t, lat, lng).altitude + 1.2) * 255;
      const hi = nightAmount(sunPosition(t, lat, lng).altitude - 1.2) * 255;
      expect(v).toBeGreaterThanOrEqual(Math.floor(lo));
      expect(v).toBeLessThanOrEqual(Math.ceil(hi));
    }
  });

  it('has the polar night in the north and the midnight sun in the south in December', () => {
    expect(grid[cell(80, 0)]).toBe(255);
    expect(grid[cell(80, 120)]).toBe(255);
    expect(grid[cell(-80, 0)]).toBe(0);
    expect(grid[cell(-80, 120)]).toBe(0);
  });

  it('covers about half the world in night and the rest in day, with a dusk band between', () => {
    // Counted on the globe (each row weighted by its true area), not on the flat grid.
    let dark = 0, light = 0, dusk = 0, all = 0;
    for (let y = 0; y < H; y++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / H)));
      const wt = Math.cos(lat) ** 2;
      for (let x = 0; x < W; x++) {
        const v = grid[y * W + x]!;
        if (v === 0) light += wt; else if (v === 255) dark += wt; else dusk += wt;
        all += wt;
      }
    }
    expect(dusk / all).toBeGreaterThan(0.05);
    expect(dusk / all).toBeLessThan(0.3);
    expect(Math.abs(dark - light) / all).toBeLessThan(0.15);
  });
});
