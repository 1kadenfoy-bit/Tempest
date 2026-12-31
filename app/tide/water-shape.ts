// The shape of the water on screen, from the base map's own water, as a
// picture the tide's colours are cut to: the sea, the tidal part of the Fraser
// and the Pitt, and Pitt Lake. Other lakes and rivers have no tide and keep
// the map's blue. Read from the map's pieces themselves, not from what the map
// has drawn so far, so that the colours never go blank while it zooms. A
// picture is drawn in a worker (water-picture.ts): on the page it stopped the
// map for 0.1 to 0.2 s each time (Kaden's recording, Dec 31).
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { BBox } from '../../core/geo/grid-request';
import { mercX, mercY } from '../../core/geo/mercator';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';
import { mapPiece } from '../map/town-tiles';
import { inside } from '../map/ground-at';
import { RUNNING, SEA, TIDAL, waterOf, type Sort } from './water-picture';
import { askShape } from './water-work';

export { lakes, openWaters } from './water-picture';

/** The tidal water over a box (degrees), or another `sort`, `side` px along its longer side; rejects when a piece of the map cannot be read. */
export const waterShape = (box: BBox, zoom: number, side = 2048, sort: Sort = TIDAL): Promise<ShapeField> => askShape({ box, zoom, side, sort: sort.id });

/** The shores are whole at this zoom. */
const SHORE_ZOOM = 14;
/** What the map shows at a place: water with a tide, other water, or land; null where it has no piece there. */
export async function shownAt(lat: number, lon: number): Promise<'tidal' | 'fresh' | 'land' | null> {
  const n = 2 ** SHORE_ZOOM, x = (((mercX(lon) % 1) + 1) % 1) * n, y = mercY(lat) * n;
  const water = await waterOf(SHORE_ZOOM, Math.floor(x), Math.floor(y), TIDAL, mapPiece).catch(() => null);
  if (!water) return null;
  const here = water.filter((w) => inside(w.rings.map((r) => r.map(([a, b]) => ({ x: a, y: b }))), x - Math.floor(x), y - Math.floor(y)));
  return here.some((w) => w.has) ? 'tidal' : here.length ? 'fresh' : 'land';
}

/** Whether a place (Web Mercator) is water, by the finest shape that reaches it; null where none does. */
export function wetIn(shapes: readonly (ShapeField | null)[], x: number, y: number): boolean | null {
  for (const s of shapes) {
    if (!s) continue;
    const u = (x - s.merc[0] - Math.floor(x - s.merc[0])) / (s.merc[2] - s.merc[0]), v = (y - s.merc[1]) / (s.merc[3] - s.merc[1]);
    if (u >= 0 && v >= 0 && u < 1 && v < 1) return s.data[Math.floor(v * s.height) * s.width + Math.floor(u * s.width)]! >= 128;
  }
  return null;
}

const widthOf = (b: BBox) => b[2] - b[0];
const holds = (a: BBox, b: BBox) => a[0] <= b[0] && a[1] <= Math.max(-LAT, b[1]) && a[2] >= b[2] && a[3] >= Math.min(LAT, b[3]);
const LAT = 85;
/** A box grown by a share of itself on every side, inside the map. */
const grown = ([w, s, e, n]: BBox, by: number): BBox => [w - (e - w) * by, Math.max(-LAT, s - (n - s) * by), e + (e - w) * by, Math.min(LAT, n + (n - s) * by)];

/** Margin of the finest picture round the screen, and of the wide one beneath it, as shares of the screen. */
const MARGIN = 0.12, AROUND = 4.5;
/** The wide picture is made again once the screen is this much smaller than it. */
const TOO_WIDE = 30;
/** Screens of room kept round the view inside the wide picture: another is asked for while the map still has some left, not once it is out. */
const AHEAD = 1;
/** Pixels along the whole world's picture. At half of it a strait 20 km wide is only partly water, and its colours faded for a moment whenever the wide picture was late (Juan de Fuca Strait, Dec 31 2026). */
const WORLD_SIDE = 2048;

/**
 * The water where the map is, kept ahead of the map: the screen's own, sharp;
 * a wide one round it, for a map that zooms out or is dragged before the sharp
 * one is there; and the whole world's beneath both. An old picture stays until
 * the next one is whole.
 */
export function waterShapes(show: (shapes: (ShapeField | null)[]) => void, sort: Sort = TIDAL) {
  let near: ShapeField | null = null, around: ShapeField | null = null, world: ShapeField | null = null;
  let aroundBox: BBox | null = null, seq = 0, makingAround = false, makingWorld = false;
  const now = () => show([near, around, world]);
  const failed = (err: unknown) => console.warn('the water’s shape did not load', err);

  async function wide(view: BBox, zoom: number) {
    const box = grown(view, AROUND);
    if (makingAround || widthOf(box) >= 360) return;
    makingAround = true;
    try { around = await waterShape(box, zoom, undefined, sort); aroundBox = box; now(); } catch (err) { failed(err); } finally { makingAround = false; }
  }
  async function whole() {
    if (world || makingWorld) return;
    makingWorld = true;
    try { world = await waterShape([-180, -LAT, 180, LAT], 2, WORLD_SIDE, sort); now(); } catch (err) { failed(err); } finally { makingWorld = false; }
  }
  return {
    /** What is held, shown again at once. */
    now,
    /** The map moves: only a view that comes near the edge of the wide picture asks for another. */
    moving(view: BBox, zoom: number) { if (!aroundBox || !holds(aroundBox, grown(view, AHEAD))) void wide(view, zoom); },
    /** The map rests here. */
    async settled(view: BBox, zoom: number): Promise<void> {
      const mine = ++seq;
      try {
        const got = await waterShape(grown(view, MARGIN), zoom, undefined, sort);
        if (mine !== seq) return;
        near = got;
        now();
      } catch (err) { failed(err); }
      await whole();
      if (mine === seq && (!aroundBox || !holds(aroundBox, grown(view, AHEAD)) || widthOf(aroundBox) > TOO_WIDE * widthOf(view))) await wide(view, zoom);
    },
  };
}

/** What the map shows at a place: the sea or an inlet, a lake, running water, or land. Null when the map cannot be read. */
export async function waterAtPlace(lat: number, lon: number): Promise<'sea' | 'lake' | 'river' | 'land' | null> {
  const n = 2 ** AT_PLACE, gx = mercX(lon - 360 * Math.floor((lon + 180) / 360)) * n, gy = mercY(lat) * n;
  for (let up = 0; up <= AT_PLACE; up += 2) {
    const k = 2 ** up, x = Math.floor(gx / k), y = Math.floor(gy / k), data = await mapPiece(AT_PLACE - up, x, y).catch(() => null);
    if (!data?.byteLength) continue;
    const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.water, px = gx / k - x, py = gy / k - y;
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3 || !inside(f.loadGeometry(), px * layer.extent, py * layer.extent)) continue;
      const kind = String(f.properties.kind ?? ''), detail = String(f.properties.kind_detail ?? '');
      return SEA.has(kind) || SEA.has(detail) ? 'sea' : RUNNING.has(kind) || RUNNING.has(detail) ? 'river' : 'lake';
    }
    return 'land';
  }
  return null;
}
/** Close enough to tell a small lake, and not so close that the stored map has no piece. */
const AT_PLACE = 13;
