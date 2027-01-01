import { describe, expect, it } from 'vitest';
import { MAP_LAT, MAX_CELLS, askable, gridRequest, gridRequests, spacingForZoom, wrapLon } from './grid-request';

const BC: [number, number, number, number] = [-139.1, 48.2, -114, 60];

describe('grid request', () => {
  it('snaps the view outward so small pans reuse the grid', () => {
    const a = gridRequest([-123.3, 49.2, -122.6, 49.7], 10, BC)!;
    const b = gridRequest([-123.2, 49.25, -122.7, 49.6], 10, BC)!;
    expect(a.bbox).toEqual([-124, 49, -122, 50]);
    expect(a.key).toBe(b.key);
  });
  it('uses model spacing close in and coarser far out', () => {
    expect(spacingForZoom(11)).toBe(0.0225);
    // A 1 km model in its own squares close in, and never coarser than before for a coarse one.
    expect(spacingForZoom(11, 0, 0.009)).toBe(0.009);
    expect(spacingForZoom(8, 0, 0.009)).toBe(0.0225);
    expect(spacingForZoom(11, 0, 0.2)).toBe(0.0225);
    expect(spacingForZoom(5)).toBe(0.09);
    const r = gridRequest([-124, 49, -122, 50], 10, BC)!;
    expect(r.ny).toBe(44);
    expect(r.nx).toBeGreaterThan(55);
  });
  it('clips to the limit, and gives nothing outside it', () => {
    expect(gridRequest([-150, 40, -100, 70], 4, BC)!.bbox).toEqual([-139.1, 48.2, -114, 60]);
    expect(gridRequest([-80, 40, -70, 45], 8, BC)).toBeNull();
  });
});

describe('weather everywhere (globe task 8)', () => {
  it('grows coarser zoomed out, about 2.5 screen points a cell: 0.125°, 0.25°, 0.5° and 1°', () => {
    expect(spacingForZoom(4, 50)).toBe(0.09); // zoom 4 and in: as before, at any latitude
    expect(spacingForZoom(3.5)).toBe(0.125);
    expect(spacingForZoom(2.2)).toBe(0.25);
    expect(spacingForZoom(1)).toBe(0.5);
    expect(spacingForZoom(0)).toBe(1);
    // Towards the poles the map is drawn larger at the same zoom, so the cells are finer.
    expect(spacingForZoom(2.2, 60)).toBe(0.125);
    expect(spacingForZoom(0, 60)).toBe(0.5);
  });
  it('asks for the whole Earth once when the view goes round it, at 1° and no more than the cap', () => {
    const rs = gridRequests([-180, -34.78, 180, 90], 0);
    expect(rs).toHaveLength(1);
    expect(rs[0]!.bbox).toEqual([-180, -40, 180, MAP_LAT]);
    expect(rs[0]!.nx * rs[0]!.ny).toBeLessThanOrEqual(MAX_CELLS);
    expect(rs[0]!.ny).toBe(125);
  });
  it('splits a view across the 180° line in two, each drawn where the screen shows it', () => {
    const rs = gridRequests([174.72, 41.22, 183.28, 53.68], 5);
    expect(rs.map((r) => [r.bbox, r.shift])).toEqual([[[174, 41, 180, 54], 0], [[-180, 41, -176, 54], 360]]);
    // West of the line: the same, with the left piece shifted back.
    const ws = gridRequests([-197.7, 28.25, -142.3, 72.28], 3);
    expect(ws.map((r) => [r.bbox[0], r.bbox[2], r.shift])).toEqual([[161.25, 180, -360], [-180, -141.25, 0]]);
  });
  it('leaves a view inside -180..180 as one piece, as before', () => {
    const rs = gridRequests([-123.3, 49.2, -122.6, 49.7], 10);
    expect(rs).toHaveLength(1);
    expect(rs[0]!.bbox).toEqual([-124, 49, -122, 50]);
    expect(rs[0]!.shift).toBe(0);
  });
  it('keeps every grid under the cap', () => {
    for (const z of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const r of gridRequests([-200, -80, 160, 85], z)) expect(r.nx * r.ny, `zoom ${z}`).toBeLessThanOrEqual(MAX_CELLS);
    }
  });
  it('brings places into the range the services take', () => {
    expect(wrapLon(183.5)).toBeCloseTo(-176.5);
    expect(wrapLon(-197)).toBeCloseTo(163);
    expect(askable(163.84, -327.68)).toEqual({ lat: 90, lon: 32.32 });
  });
});
