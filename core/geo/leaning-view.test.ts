// Area: maps
import { describe, expect, it } from 'vitest';
import { FAR, groundInView, groundTop, placeAt, type LeaningCamera } from './leaning-view';
import { mercX, mercY } from './mercator';

const camera: LeaningCamera = { lng: -123, lat: 49.4, zoom: 12, bearing: 0, pitch: 0, fieldOfView: 52, width: 390, height: 844, middle: { x: 195, y: 422 } };
/** The box in points of the map from its middle: west, south, east, north. */
const inPoints = (c: LeaningCamera, top?: number, bottom?: number) => {
  const [w, s, e, n] = groundInView(c, top, bottom);
  const world = 512 * 2 ** c.zoom;
  return [mercX(w) - mercX(c.lng), mercY(c.lat) - mercY(s), mercX(e) - mercX(c.lng), mercY(c.lat) - mercY(n)].map((x) => x * world) as [number, number, number, number];
};

describe('the ground a leaning camera sees', () => {
  it('is the screen itself when the map lies flat', () => {
    const [w, s, e, n] = inPoints(camera);
    expect(w).toBeCloseTo(-195, 3);
    expect(e).toBeCloseTo(195, 3);
    expect(n).toBeCloseTo(422, 3);
    expect(s).toBeCloseTo(-422, 3);
  });

  it('knows the middle of the map sits above the card', () => {
    const [, s, , n] = inPoints({ ...camera, middle: { x: 195, y: 262 } });
    expect(n).toBeCloseTo(262, 3);
    expect(s).toBeCloseTo(-582, 3);
  });

  it('reaches further ahead and wider as the map leans, and stops short of the horizon', () => {
    const leaning = { ...camera, pitch: 70, middle: { x: 195, y: 262 } };
    const reach = 422 / Math.tan((26 * Math.PI) / 180);
    const [w, s, e, n] = inPoints(leaning);
    // Ahead: as far as FAR allows, the ground there drawn FAR times smaller, so FAR times as wide.
    expect(n).toBeCloseTo(((FAR - 1) * reach) / Math.sin((70 * Math.PI) / 180), 1);
    expect(e - w).toBeCloseTo(390 * FAR, 1);
    // Behind: less than on the flat map, as the camera looks away from it.
    expect(s).toBeGreaterThan(-582 / Math.cos((70 * Math.PI) / 180));
    expect(s).toBeLessThan(0);
  });

  it('turns with the map', () => {
    const [w, s, e, n] = inPoints({ ...camera, pitch: 70, bearing: 90 });
    expect(e).toBeGreaterThan(-w);
    expect(n).toBeCloseTo(-s, 3);
  });

  it('takes in only the strip asked for', () => {
    const [, s, , n] = inPoints(camera, 100, 400);
    expect(n).toBeCloseTo(322, 3);
    expect(s).toBeCloseTo(22, 3);
  });

  it('finds the place under a point of the screen, and none in the sky', () => {
    const leaning = { ...camera, pitch: 74, bearing: 30, middle: { x: 195, y: 262 } };
    const middle = placeAt(leaning, 195, 262)!;
    expect(middle.lng).toBeCloseTo(-123, 6);
    expect(middle.lat).toBeCloseTo(49.4, 6);
    const top = groundTop(leaning);
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(262);
    expect(placeAt(leaning, 195, top - 1)).toBeNull();
    // The corners of the ground on screen are the corners the box is made of.
    const [w, s, e, n] = groundInView(leaning);
    for (const [x, y] of [[0, top], [390, top], [0, 844], [390, 844]] as const) {
      const p = placeAt(leaning, x, y)!;
      expect(p.lng).toBeGreaterThan(w - 1e-6);
      expect(p.lng).toBeLessThan(e + 1e-6);
      expect(p.lat).toBeGreaterThan(s - 1e-6);
      expect(p.lat).toBeLessThan(n + 1e-6);
    }
    expect(placeAt(leaning, 390, top)!.lng).toBeCloseTo(e, 6);
  });

  it('has no sky while the map is seen from above', () => {
    expect(groundTop(camera)).toBe(0);
    expect(groundTop({ ...camera, pitch: 38 })).toBe(0);
  });
});
