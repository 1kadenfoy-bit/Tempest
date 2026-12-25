// Area: weather
import { describe, expect, it } from 'vitest';
import { depthAt, depthField, modelDepth, type SnowGrid } from './ground-depth';

/** 20 x 20 squares of about 2.5 km; the ground climbs northward 100 m a row, with 10 cm of snow for each 100 m. */
function grid(): SnowGrid {
  const nx = 20, ny = 20, heights = new Float32Array(nx * ny), depths = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { heights[j * nx + i] = j * 100; depths[j * nx + i] = j * 0.1; }
  return { bbox: [-123, 49, -122.3, 49.45], nx, ny, heights, depths };
}
const lat = 49 + (10.5 / 20) * 0.45, lon = -122.65; // a square at 1,000 m with 1 m of snow

describe('the depth at the real height', () => {
  it('moves the square’s snow up and down with the height', () => {
    const f = depthField(grid(), []);
    expect(modelDepth(f, lon, lat, 1000)!).toBeCloseTo(1, 1);
    expect(modelDepth(f, lon, lat, 1300)!).toBeGreaterThan(1.2);
    expect(modelDepth(f, lon, lat, 700)!).toBeLessThan(0.8);
    expect(modelDepth(f, lon, lat, -2000)).toBe(0);
    expect(modelDepth(f, -130, lat, 1000)).toBeNull();
  });
  it('is pulled by a station nearby, less by one far below, and not by one it leaves out', () => {
    const near = { lat, lon, elevation: 1000, cm: 200 }, plain = depthAt(depthField(grid(), []), lon, lat, 1000)!;
    const pulled = depthAt(depthField(grid(), [near]), lon, lat, 1000)!;
    expect(pulled).toBeGreaterThan(plain + 0.3);
    expect(pulled).toBeLessThan(2);
    const below = depthAt(depthField(grid(), [{ ...near, elevation: 100, cm: 20 }]), lon, lat, 1000)!;
    expect(below - plain).toBeLessThan(pulled - plain);
    expect(depthAt(depthField(grid(), [near]), lon, lat, 1000, near)!).toBeCloseTo(plain, 6);
  });
  it('makes up no snow where the ground is bare and flat', () => {
    const g = grid(); g.depths.fill(0); g.heights.fill(100);
    expect(depthAt(depthField(g, []), lon, lat, 900)).toBe(0);
  });
});
