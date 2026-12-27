// The water round a place as the wind sees it (core/waves/growth.ts), from
// the base map's own outlines: every shore for the open water to end at, and
// which of it is lake.
import type { BBox } from '../../core/geo/grid-request';
import type { Lakes } from '../../core/waves/field';
import { lakes as lakesOnly, openWaters, waterShape } from '../tide/water-shape';
import { Kept } from '../tide/kept';

const kept = new Kept<Lakes>(24 * 3_600_000, 8);
/** Squares along the longer side. */
const SIDE = 1024;
/** Shores this far off still shelter a lake (km). */
const ROUND = 50;

export function boxRound([w, s, e, n]: BBox, km = ROUND): BBox {
  const up = km / 111.2, side = up / Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180));
  return [w - side, Math.max(-84, s - up), e + side, Math.min(84, n + up)];
}
const keyOf = (box: BBox) => `shores|${box.map((x) => x.toFixed(3)).join(',')}`;
export const heldLakes = (view: BBox): Lakes | null => kept.held(keyOf(boxRound(view)));
/** The water of a box and of the country round it. */
export function lakesRound(view: BBox): Promise<Lakes | null> {
  const box = boxRound(view);
  return kept.ask(keyOf(box), async () => {
    const [all, fresh] = await Promise.all([waterShape(box, 13, SIDE, openWaters), waterShape(box, 13, SIDE, lakesOnly)]);
    const lat = (box[1] + box[3]) / 2, km = ((all.merc[2] - all.merc[0]) * 40_075 * Math.cos((lat * Math.PI) / 180)) / all.width;
    return { merc: all.merc, water: { width: all.width, height: all.height, data: all.data, km }, fresh: fresh.data };
  });
}
