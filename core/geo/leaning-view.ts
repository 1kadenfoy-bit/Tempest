// The ground a leaning camera sees, for the parts of the app that load what is
// on screen. Pure geometry: the map drawn as a plane at the height of the
// middle of the screen, seen by a camera tipped back from straight down.
//
// The map library's own answer stops short of the horizon by an amount that
// does not know the middle of the map sits above the card, so in a view along
// the mountains it left out most of what lies ahead.
import type { BBox } from './grid-request';
import { latOf, lonOf, mercX, mercY } from './mercator';

export interface LeaningCamera {
  /** The place at the middle of the map. */
  lng: number;
  lat: number;
  zoom: number;
  /** Degrees: the direction that is up, the lean from straight down, and the scene taken in top to bottom. */
  bearing: number;
  pitch: number;
  fieldOfView: number;
  /** The screen, and where on it the middle of the map sits, in points. */
  width: number;
  height: number;
  middle: { x: number; y: number };
}

/** What a camera is read from. The map library's own map fits it. */
export interface MapView {
  getCanvas(): { clientWidth: number; clientHeight: number };
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  getBearing(): number;
  getPitch(): number;
  getVerticalFieldOfView(): number;
  getPadding(): { top?: number; bottom?: number; left?: number; right?: number };
}

/** The camera a map is drawn with now. */
export function cameraOf(map: MapView): LeaningCamera {
  const { clientWidth: width, clientHeight: height } = map.getCanvas();
  const { lng, lat } = map.getCenter();
  const p = map.getPadding();
  return {
    lng, lat, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), fieldOfView: map.getVerticalFieldOfView(), width, height,
    middle: { x: (width + (p.left ?? 0) - (p.right ?? 0)) / 2, y: (height + (p.top ?? 0) - (p.bottom ?? 0)) / 2 },
  };
}

/**
 * How far ahead counts as on screen, in depths of the middle: ground this many times further from the camera is drawn
 * that many times smaller, a strip of a few points under the horizon and mostly haze. Past it, each point of screen
 * would ask for kilometres of weather.
 */
export const FAR = 2.5;
/**
 * How far ahead the ground itself is drawn (Kaden, Dec 24 2026: "Can we make the map have a longer view? Like see
 * farther?"). Far ground comes in a few coarse pieces, so twice the distance is two pieces more; the weather's detail
 * is shared out over all the ground it is read for, so it stops at FAR, where the haze has taken most of its colour.
 */
export const DRAWN_FAR = 4;
/** From this lean the horizon can come on screen; under it the map library's own answers hold. */
export const LEANING = 45;
const RAD = Math.PI / 180;

/** The camera's distance to the middle, in points of the map at this zoom. */
const reachOf = (c: LeaningCamera): number => c.height / 2 / Math.tan((c.fieldOfView * RAD) / 2);

/** How far down the screen the ground begins: FAR ahead, with haze and sky above it. 0 when it fills the screen. */
export function groundTop(c: LeaningCamera): number {
  const lean = c.pitch * RAD;
  if (lean < 0.01) return 0;
  return Math.max(0, c.middle.y - (((FAR - 1) / FAR) * reachOf(c)) / Math.tan(lean));
}

/** The place a point of the screen shows, or null in the sky and past FAR. */
export function placeAt(c: LeaningCamera, x: number, y: number): { lng: number; lat: number } | null {
  if (y < groundTop(c)) return null;
  const lean = c.pitch * RAD;
  const reach = reachOf(c);
  const ahead = reach * Math.cos(lean) * Math.tan(lean + Math.atan((c.middle.y - y) / reach)) - reach * Math.sin(lean);
  const side = (x - c.middle.x) * (1 + (ahead * Math.sin(lean)) / reach);
  const world = 512 * 2 ** c.zoom;
  const cos = Math.cos(c.bearing * RAD), sin = Math.sin(c.bearing * RAD);
  return { lng: lonOf(mercX(c.lng) + (side * cos + ahead * sin) / world), lat: latOf(mercY(c.lat) + (side * sin - ahead * cos) / world) };
}

/**
 * The box holding the ground between two lines across the screen (`top` and `bottom`, in points from the top; the
 * whole screen when left out), up to FAR ahead. West to east past ±180 where the view crosses that line.
 */
export function groundInView(c: LeaningCamera, top = 0, bottom = c.height): BBox {
  const lean = c.pitch * RAD;
  const reach = reachOf(c);
  const ahead = (y: number) => {
    // Above the middle by v points: the ray's own lean, and where it meets the ground.
    const v = c.middle.y - y;
    const far = ((FAR - 1) * reach) / Math.max(1e-6, Math.sin(lean));
    const angle = lean + Math.atan(v / reach);
    if (angle >= Math.PI / 2) return far;
    return Math.min(far, reach * Math.cos(lean) * Math.tan(angle) - reach * Math.sin(lean));
  };
  const world = 512 * 2 ** c.zoom;
  const x0 = mercX(c.lng), y0 = mercY(c.lat);
  const cos = Math.cos(c.bearing * RAD), sin = Math.sin(c.bearing * RAD);
  let w = Infinity, e = -Infinity, n = Infinity, s = -Infinity;
  for (const y of [top, bottom]) {
    const f = ahead(y);
    const depth = 1 + (f * Math.sin(lean)) / reach;
    for (const x of [0, c.width]) {
      const side = (x - c.middle.x) * depth;
      const mx = x0 + (side * cos + f * sin) / world, my = y0 + (side * sin - f * cos) / world;
      w = Math.min(w, mx); e = Math.max(e, mx); n = Math.min(n, my); s = Math.max(s, my);
    }
  }
  return [lonOf(w), latOf(Math.min(1, s)), lonOf(e), latOf(Math.max(0, n))];
}
