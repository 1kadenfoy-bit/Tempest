import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { groundUnder } from './ground-under';

// A camera leaning a little: ground of height h shows h × 10 points higher on screen than bare ground there.
const height = (lng: number, lat: number) => 1 + Math.sin(lng / 20) * 0.5 + lat / 400;
const flat = (p: { x: number; y: number }) => ({ lng: p.x, lat: p.y });
const fake = (terrain: boolean) => ({
  getTerrain: () => (terrain ? {} : null),
  project: (at: { lng: number; lat: number }) => ({ x: at.lng, y: at.lat - 10 * height(at.lng, at.lat) }),
  unproject: vi.fn(([x, y]: [number, number]) => flat({ x, y })),
  _camera: { transform: { screenPointToLocation: flat } },
});

describe('groundUnder', () => {
  it('finds the raised ground that shows at a point, without the slow answer', () => {
    const map = fake(true), under = groundUnder(map as unknown as MapLibreMap);
    for (const [x, y] of [[10, 20], [200, 400], [380, 800]] as const) {
      const seen = map.project(under(x, y));
      expect(Math.hypot(seen.x - x, seen.y - y)).toBeLessThan(0.1);
    }
    expect(map.unproject).not.toHaveBeenCalled();
  });
  it('is the map’s own answer on the flat map', () => {
    const map = fake(false);
    expect(groundUnder(map as unknown as MapLibreMap)(5, 6)).toEqual({ lng: 5, lat: 6 });
    expect(map.unproject).toHaveBeenCalledOnce();
  });
});
