// Where to stand to see a route, or a set of hikes, on the leaning map: the
// middle, zoom and direction that bring every point into the free part of the
// screen. The map library fits a box seen from straight above; leaning, the
// near end would hang off the bottom. Pure geometry, the reverse of
// leaning-view.ts.
import { latOf, lonOf, mercX, mercY, metresPerPoint } from './mercator';

export interface Spot { lng: number; lat: number; /** Height (m). */ e?: number }

export interface Screen {
  width: number;
  height: number;
  /** Degrees of the scene taken in, top to bottom. */
  fieldOfView: number;
  /** The free part of the screen, in points from its top left. */
  free: { x0: number; y0: number; x1: number; y1: number };
  /** Where on the screen the map's own middle sits; the middle of the free part when left out. */
  middle?: { x: number; y: number };
}

export interface RouteView { center: [number, number]; zoom: number; bearing: number; pitch: number }

const RAD = Math.PI / 180;

/** The compass direction from one place to another, degrees from north. */
export function directionTo(a: Spot, b: Spot): number {
  return (Math.atan2(mercX(b.lng) - mercX(a.lng), mercY(a.lat) - mercY(b.lat)) / RAD + 360) % 360;
}

/**
 * The closest view with every point inside the free part. `lean` gives the
 * lean at a zoom, `bearing` the direction that is up.
 */
export function viewOf(points: readonly Spot[], screen: Screen, bearing: number, lean: (zoom: number) => number, zooms: { from: number; to: number }): RouteView {
  const { free } = screen;
  const tx = (free.x0 + free.x1) / 2, ty = (free.y0 + free.y1) / 2;
  const { x: mx, y: my } = screen.middle ?? { x: tx, y: ty };
  const reach = screen.height / 2 / Math.tan((screen.fieldOfView * RAD) / 2);
  const cos = Math.cos(bearing * RAD), sin = Math.sin(bearing * RAD);
  const m = points.map((p) => ({ x: mercX(p.lng), y: mercY(p.lat), e: p.e ?? 0 }));
  const box = m.reduce((b, p) => [Math.min(b[0]!, p.x), Math.min(b[1]!, p.y), Math.max(b[2]!, p.x), Math.max(b[3]!, p.y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const start = { x: (box[0]! + box[2]!) / 2, y: (box[1]! + box[3]!) / 2 };
  const lat = latOf(start.y);
  const steps = Math.ceil((zooms.to - zooms.from) * 10);
  for (let k = 0; ; k++) {
    const zoom = Math.max(zooms.from, zooms.to - k / 10);
    const pitch = lean(zoom), l = pitch * RAD, world = 512 * 2 ** zoom, up = 1 / metresPerPoint(zoom, lat);
    let c = start, fits = false;
    // Two or three steps bring the picture of the points to the middle of the free part.
    for (let step = 0; step < 5; step++) {
      // The height of the ground at the middle, from the point nearest to it.
      const near = m.reduce((b, p) => (Math.hypot(p.x - c.x, p.y - c.y) < Math.hypot(b.x - c.x, b.y - c.y) ? p : b));
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, behind = false;
      for (const p of m) {
        const dx = (p.x - c.x) * world, dy = (p.y - c.y) * world, h = (p.e - near.e) * up;
        const side = dx * cos + dy * sin, ahead = dx * sin - dy * cos;
        const depth = reach + ahead * Math.sin(l) - h * Math.cos(l);
        if (depth < reach * 0.15) { behind = true; continue; }
        const x = mx + (side * reach) / depth, y = my - ((ahead * Math.cos(l) + h * Math.sin(l)) * reach) / depth;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (behind || !Number.isFinite(x0)) break;
      fits = x0 >= free.x0 && x1 <= free.x1 && y0 >= free.y0 && y1 <= free.y1;
      const offX = (x0 + x1) / 2 - tx, offY = (y0 + y1) / 2 - ty;
      if (Math.abs(offX) < 2 && Math.abs(offY) < 2) break;
      const side = offX, ahead = -offY / Math.max(0.25, Math.cos(l));
      c = { x: c.x + (side * cos + ahead * sin) / world, y: c.y + (side * sin - ahead * cos) / world };
    }
    const view: RouteView = { center: [lonOf(c.x), latOf(c.y)], zoom, bearing, pitch };
    if (fits || k >= steps) return view;
  }
}
