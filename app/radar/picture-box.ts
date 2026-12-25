// How much of the map one radar picture covers, and how sharp it is. Pure
// numbers: no map, no network.
import type { MercBox } from '../../render/grid-gl/picture-layer';

/** ECCC's pixels are 1 km; asked for finer than that they keep their edges when the map is closer in (metres on the ground). */
const SHARPEST_M = 250;
/** The most pixels along a side: twelve such pictures stay under 50 MB on the graphics chip. */
export const MOST_PX = 1024;
/** How far past each edge of the screen a picture reaches, as a share of the screen, so a small move needs no new one. */
const MARGIN = 0.35;
/** A picture is asked for again when one this many times sharper could be had. */
const TOO_COARSE = 1.6;
const EARTH_M = 40_075_016.686;

export interface PicturePlan { box: MercBox; width: number; height: number }

/** The part two boxes share, or null. */
function shared(a: MercBox, b: MercBox): MercBox | null {
  const x: MercBox = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return x[0] < x[2] && x[1] < x[3] ? x : null;
}

/** The width of one pixel, 0 to 1 across the world. */
const pixel = (p: PicturePlan) => (p.box[2] - p.box[0]) / p.width;

/**
 * The picture to ask for so it covers this view, within the area that has radar: the one in use while it still
 * covers the view and is about as sharp as it can be; null where there is no radar in view.
 */
export function planPicture(view: MercBox, area: MercBox, now: PicturePlan | null): PicturePlan | null {
  const seen = shared(view, area);
  if (!seen) return null;
  const w = view[2] - view[0], h = view[3] - view[1];
  const box = shared([view[0] - w * MARGIN, view[1] - h * MARGIN, view[2] + w * MARGIN, view[3] + h * MARGIN], area)!;
  const bw = box[2] - box[0], bh = box[3] - box[1];
  // Metres on the ground shrink towards the pole on this map: a pixel's share of the world grows by as much.
  const across = Math.PI * (1 - (box[1] + box[3]));
  const px = Math.max((SHARPEST_M * Math.cosh(across)) / EARTH_M, Math.max(bw, bh) / MOST_PX);
  if (now) {
    const covers = now.box[0] <= seen[0] && now.box[1] <= seen[1] && now.box[2] >= seen[2] && now.box[3] >= seen[3];
    if (covers && pixel(now) <= px * TOO_COARSE) return now;
  }
  return { box, width: Math.max(1, Math.round(bw / px)), height: Math.max(1, Math.round(bh / px)) };
}
