import { describe, expect, it } from 'vitest';
import { EQUATOR_M, GLOBE_RADIUS, gridMesh, isGlobe, mercatorToSphere, metresPerUnitAt, projectFor3D, scaleZ } from './globe';
import { toMercX, toMercY } from './webgl';

const identity = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

describe('the globe helper', () => {
  it('knows the globe variant from MapLibre\'s define', () => {
    expect(isGlobe({ shaderData: { variantName: 'globe', vertexShaderPrelude: '', define: '#define GLOBE' } })).toBe(true);
    expect(isGlobe({ shaderData: { variantName: 'mercator', vertexShaderPrelude: '', define: '#define PROJECTION_MERCATOR' } })).toBe(false);
  });

  it('puts mercator positions on the unit sphere as MapLibre does', () => {
    const p = [0, 0, 0];
    // Null Island faces +z, the north pole is +y, 90° east is +x.
    mercatorToSphere(0.5, 0.5, p);
    expect(p[0]).toBeCloseTo(0, 9); expect(p[1]).toBeCloseTo(0, 9); expect(p[2]).toBeCloseTo(1, 9);
    mercatorToSphere(0.75, 0.5, p);
    expect(p[0]).toBeCloseTo(1, 9);
    // Mt Seymour: the latitude comes back from the sphere.
    mercatorToSphere(toMercX(-122.948), toMercY(49.3895), p);
    expect((Math.asin(p[1]!) * 180) / Math.PI).toBeCloseTo(49.3895, 6);
    expect((Math.atan2(p[0]!, p[2]!) * 180) / Math.PI).toBeCloseTo(-122.948, 6);
    expect(Math.hypot(p[0]!, p[1]!, p[2]!)).toBeCloseTo(1, 12);
  });

  it('places a point on the ball at its height, and blends into the flat map', () => {
    const out = new Float64Array(3);
    // A matrix whose w is the sphere's z (towards Null Island), so the height shows in w.
    const main = identity();
    main[11] = 1; main[15] = 0;
    // Fully on the globe: the sphere point, raised by the height (one radius up doubles it).
    projectFor3D(main, identity(), 1, 0.5, 0.5, 0, out);
    expect(out[0]).toBeCloseTo(0, 12); expect(out[1]).toBeCloseTo(0, 12); expect(out[2]).toBeCloseTo(1, 12);
    projectFor3D(main, identity(), 1, 0.5, 0.5, GLOBE_RADIUS, out);
    expect(out[2]).toBeCloseTo(2, 12);
    projectFor3D(main, identity(), 1, 0.75, 0.5, 0, out);
    expect(out[0]).toBeCloseTo(1, 12); expect(out[2]).toBeCloseTo(0, 12);
    // Halfway: the mean of the globe's and the flat map's places (the flat one takes metres).
    const sphere = identity();
    projectFor3D(sphere, identity(), 0.5, 0.75, 0.5, 0, out);
    expect(out[0]).toBeCloseTo((1 + 0.75) / 2, 9);
    expect(out[1]).toBeCloseTo((0 + 0.5) / 2, 9);
    expect(out[2]).toBeCloseTo(1, 9);
    // Zoomed in (no globe left), the flat map alone, heights in metres through its third column.
    const flat = identity();
    flat[11] = 0.001;
    projectFor3D(sphere, flat, 0, 0.75, 0.5, 2000, out);
    expect([...out]).toEqual([0.75, 0.5, 3]);
  });

  it('scales a matrix to take heights in metres', () => {
    const m = identity();
    m[14] = 5;
    scaleZ(m, 0.5);
    expect([m[8], m[9], m[10], m[11], m[14]]).toEqual([0, 0, 0.5, 0, 5]);
    expect(metresPerUnitAt(0)).toBe(EQUATOR_M);
    expect(metresPerUnitAt(60)).toBeCloseTo(EQUATOR_M / 2, 3);
  });

  it('cuts a box into a grid of cells', () => {
    const { positions, indices } = gridMesh(2);
    expect(positions.length).toBe(9 * 2);
    expect(indices.length).toBe(4 * 6);
    expect([positions[0], positions[1], positions[16], positions[17]]).toEqual([0, 0, 1, 1]);
    expect(Math.max(...indices)).toBe(8);
    // 64 × 64 cells still fit 16-bit indices.
    expect(gridMesh(64).indices.length).toBe(64 * 64 * 6);
    expect(Math.max(...gridMesh(64).indices)).toBeLessThan(65536);
  });
});
