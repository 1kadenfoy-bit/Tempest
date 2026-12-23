import { describe, expect, it } from 'vitest';
import { groundLines, type GroundPiece } from './freezing-line';

/** A piece whose 2 m temperature falls from 10 °C in the south to -10 °C in the north. */
function piece(bbox: [number, number, number, number], shift = 0, rh?: number): GroundPiece {
  const nx = 20, ny = 20;
  const temp = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) temp[j * nx + i] = 10 - (20 * (j + 0.5)) / ny;
  return { bbox, nx, ny, temp, shift, ...(rh === undefined ? {} : { rh: new Float32Array(nx * ny).fill(rh) }) };
}

describe('the lines zoomed out, from the model’s own 2 m values (globe task 8)', () => {
  it('draws the 0 °C line where the 2 m temperature crosses 0 °C, with no height in its label', () => {
    const res = groundLines([piece([-130, 40, -110, 60])], ['0c'], [-130, 40, -110, 60]);
    const f = res.lines['0c'].features;
    expect(f.length).toBe(1);
    for (const [, lat] of f[0]!.geometry.coordinates) expect(Math.abs(lat - 50)).toBeLessThan(1);
    expect(f[0]!.properties.label).toBe('0 °C');
    expect(res.lines.wetbulb.features).toEqual([]);
    expect(res.share).toBeNull(); // no humidity: the model's own split
  });

  it('puts the snow line below the 0 °C line in dry air, and the snow share follows it', () => {
    const res = groundLines([piece([-130, 40, -110, 60], 0, 50)], ['0c', 'wetbulb'], [-130, 40, -110, 60]);
    const snow = res.lines.wetbulb.features[0]!.geometry.coordinates;
    // Dry air cools by evaporation: snow reaches warmer (more southerly) places than 0 °C.
    expect(Math.max(...snow.map((c) => c[1]))).toBeLessThan(50);
    expect(res.lines.wetbulb.features[0]!.properties.label).toBe('Snow line');
    const sh = res.share!;
    expect(sh.data[0]).toBe(1); // the north-west corner: snow
    expect(sh.data[sh.data.length - 1]).toBe(0); // the south-east corner: rain
  });

  it('stops the lines at a model’s edge: every point is a place (Dec 22, the crash zoomed out)', () => {
    const p = piece([-130, 40, -110, 60], 0, 50);
    // The east half belongs to another model.
    for (let k = 0; k < p.temp.length; k++) if (k % p.nx >= 10) p.temp[k] = NaN;
    const res = groundLines([p], ['0c', 'wetbulb'], [-130, 40, -110, 60]);
    for (const kind of ['0c', 'wetbulb'] as const) {
      const points = res.lines[kind].features.flatMap((f) => f.geometry.coordinates);
      expect(points.length).toBeGreaterThan(0);
      expect(points.flat().every(Number.isFinite)).toBe(true);
      expect(Math.max(...points.map((c) => c[0]))).toBeLessThan(-119);
    }
  });

  it('keeps the screen’s longitudes past the 180° line', () => {
    const res = groundLines([piece([170, 40, 180, 60]), piece([-180, 40, -170, 60], 360)], ['0c'], [170, 40, 190, 60]);
    const lons = res.lines['0c'].features.flatMap((f) => f.geometry.coordinates.map((c) => c[0]));
    expect(Math.min(...lons)).toBeGreaterThanOrEqual(170);
    expect(Math.max(...lons)).toBeGreaterThan(180);
    // In view: cells from both pieces, at their own longitudes.
    expect(res.cells.some((c) => c.lon < -170 + 1e-9)).toBe(true);
    expect(res.cells.some((c) => c.lon > 170)).toBe(true);
  });
});
