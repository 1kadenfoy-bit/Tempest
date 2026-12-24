// Area: maps
import { describe, expect, it } from 'vitest';
import { directionTo, viewOf, type Screen } from './route-view';
import { groundInView, placeAt } from './leaning-view';

const screen: Screen = { width: 390, height: 844, fieldOfView: 52, free: { x0: 30, y0: 120, x1: 360, y1: 400 } };
const zooms = { from: 5, to: 15 };
const route = [{ lng: -123.05, lat: 49.90 }, { lng: -123.02, lat: 49.93 }, { lng: -123.04, lat: 49.97 }];

/** Where a view's own screen shows each corner of the free part. */
const camera = (v: ReturnType<typeof viewOf>) => ({ lng: v.center[0], lat: v.center[1], zoom: v.zoom, bearing: v.bearing, pitch: v.pitch, fieldOfView: 52, width: 390, height: 844, middle: { x: 195, y: 260 } });

describe('where to stand to see a route', () => {
  it('reads the direction from one place to another', () => {
    expect(directionTo({ lng: -123, lat: 49 }, { lng: -123, lat: 50 })).toBeCloseTo(0);
    expect(directionTo({ lng: -123, lat: 49 }, { lng: -122, lat: 49 })).toBeCloseTo(90);
  });

  it('keeps every point in the free part, leaning or not, whichever way is up', () => {
    for (const lean of [0, 45, 65]) for (const bearing of [0, 130]) {
      const v = viewOf(route, screen, bearing, () => lean, zooms);
      const [w, s, e, n] = groundInView(camera(v), 118, 402);
      for (const p of route) {
        expect(p.lng).toBeGreaterThan(w);
        expect(p.lng).toBeLessThan(e);
        expect(p.lat).toBeGreaterThan(s);
        expect(p.lat).toBeLessThan(n);
      }
    }
  });

  it('comes as close as it can: seen from above, the longer side fills the free part', () => {
    const v = viewOf(route, screen, 0, () => 0, zooms);
    const top = placeAt(camera(v), 195, 120)!, bottom = placeAt(camera(v), 195, 400)!;
    expect(0.07 / (top.lat - bottom.lat)).toBeGreaterThan(0.9);
  });

  it('brings the points to the free part when the map keeps its middle elsewhere', () => {
    // The map's own middle is lower on the screen than the middle of the free part.
    const middle = { x: 195, y: 340 };
    const v = viewOf(route, { ...screen, middle }, 0, () => 60, zooms);
    const [w, s, e, n] = groundInView({ ...camera(v), middle }, 118, 402);
    for (const p of route) {
      expect(p.lng > w && p.lng < e).toBe(true);
      expect(p.lat > s && p.lat < n).toBe(true);
    }
    // The map's middle is then nearer than the route.
    expect(v.center[1]).toBeLessThan(49.93);
  });

  it('stays within the zooms it is given', () => {
    expect(viewOf([route[0]!], screen, 0, () => 0, { from: 5, to: 12 }).zoom).toBeCloseTo(12);
    expect(viewOf([{ lng: -170, lat: 60 }, { lng: 170, lat: -60 }], screen, 0, () => 0, zooms).zoom).toBeCloseTo(5);
  });
});
