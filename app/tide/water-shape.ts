// The shape of the water on screen, from the base map's own water, as a
// picture the tide's colours are cut to: the sea, the tidal part of the Fraser
// and the Pitt, and Pitt Lake. Other lakes and rivers have no tide and keep
// the map's blue. Read from the map's pieces themselves, not from what the map
// has drawn so far, so that the colours never go blank while it zooms.
import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { BBox } from '../../core/geo/grid-request';
import { latOf, lonOf, mercX, mercY } from '../../core/geo/mercator';
import { basinAt, onRiver } from '../../core/tide/places';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';
import { mapPiece } from '../map/town-tiles';
import { inside } from '../map/ground-at';

type Ring = [number, number][];

/** What the base map calls salt water. */
const SEA = new Set(['ocean', 'sea', 'bay', 'strait', 'fjord']);
/** Running water, by the base map's words. */
const RUNNING = new Set(['river', 'canal']);
/** The tidal part of the Fraser and the Pitt is west of here; further up, the river's own shape goes on without a tide. */
const RIVERS: BBox = [-123.3, 49.05, -122.2, 49.36];
/** The share of a river piece's corners that lie on the tidal river's line for it to count: a piece often holds a bend or a slough besides. */
const ON_RIVER = 0.15;

type Tidal = 'sea' | 'river' | null;
/** Whether a piece of water has a tide the layer knows, by its kind and its outline. */
export function tidal(kind: string, detail: string, outline: readonly (readonly number[])[]): Tidal {
  if (SEA.has(kind) || SEA.has(detail)) return 'sea';
  let lon = 0, lat = 0;
  for (const p of outline) { lon += p[0]! / outline.length; lat += p[1]! / outline.length; }
  const basin = basinAt(lon, lat);
  if (basin) return basin !== 'Harrison Lake' ? 'sea' : null;
  if (!RUNNING.has(kind) && !RUNNING.has(detail)) return null;
  // Up from New Westminster by the river's line; below it, all the arms.
  const on = outline.filter(([x = 0, y = 0]) => onRiver(x, y) || (y > 49.05 && y < 49.26 && x > -123.3 && x < -122.9)).length;
  return on >= ON_RIVER * outline.length ? 'river' : null;
}

/** Which water a picture shows: by its kind, its detail and its outline. Named, as each sort's pieces are kept apart. */
export interface Sort { id: string; of: (kind: string, detail: string, outline: readonly (readonly number[])[]) => Tidal }
const TIDAL: Sort = { id: 'tides', of: tidal };
/** Water that lies still enough for waves of its own: the sea, inlets and lakes, not rivers. */
export const openWaters: Sort = { id: 'open', of: (kind, detail) => (RUNNING.has(kind) || RUNNING.has(detail) ? null : 'sea') };
/** Lakes alone. */
export const lakes: Sort = { id: 'lakes', of: (kind, detail, outline) => (SEA.has(kind) || SEA.has(detail) ? null : openWaters.of(kind, detail, outline)) };

/** Pieces of the map read for one picture, at most: the picture shows no more than they hold. */
const PIECES = 16;
/** The map's closest pieces. */
const CLOSEST = 15;
/** Pieces whose water is kept, for the next picture over the same place. */
const KEPT = 96;

interface Water { has: 'sea' | 'river' | null; rings: Ring[] }
const kept = new Map<string, Promise<Water[] | null>>();

/** The water of a piece of the map, sorted (null: another sort), its corners in shares of the piece; null where the map has no such piece. */
function waterOf(z: number, x: number, y: number, sort: Sort): Promise<Water[] | null> {
  const key = `${sort.id}/${z}/${x}/${y}`;
  let p = kept.get(key);
  kept.delete(key);
  if (!p) {
    p = mapPiece(z, x, y).then((data) => {
      // Nothing came (no signal, or a place outside the stored map): asked again the next time.
      if (!data.byteLength) { kept.delete(key); return null; }
      return sortedWater(data, z, x, y, sort);
    });
    p.catch(() => kept.delete(key));
  }
  kept.set(key, p);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return p;
}

function sortedWater(data: ArrayBuffer, z: number, x: number, y: number, sort: Sort): Water[] {
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.water, out: Water[] = [];
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 3) continue;
    for (const polygon of classifyRings(f.loadGeometry())) {
      const rings = polygon.map((r) => r.map((q): [number, number] => [q.x / layer.extent, q.y / layer.extent]));
      const has = sort.of(String(f.properties.kind ?? ''), String(f.properties.kind_detail ?? ''), rings[0]!.map(([a, b]) => [lonOf((x + a) / 2 ** z), latOf((y + b) / 2 ** z)]));
      out.push({ has, rings });
    }
  }
  return out;
}

/** The shores are whole at this zoom. */
const SHORE_ZOOM = 14;
/** What the map shows at a place: water with a tide, other water, or land; null where it has no piece there. */
export async function shownAt(lat: number, lon: number): Promise<'tidal' | 'fresh' | 'land' | null> {
  const n = 2 ** SHORE_ZOOM, x = (((mercX(lon) % 1) + 1) % 1) * n, y = mercY(lat) * n;
  const water = await waterOf(SHORE_ZOOM, Math.floor(x), Math.floor(y), TIDAL).catch(() => null);
  if (!water) return null;
  const here = water.filter((w) => inside(w.rings.map((r) => r.map(([a, b]) => ({ x: a, y: b }))), x - Math.floor(x), y - Math.floor(y)));
  return here.some((w) => w.has) ? 'tidal' : here.length ? 'fresh' : 'land';
}

/** How many zooms up a missing piece is looked for in a larger one. */
const UP = 4;
interface Piece { x: number; y: number; n: number; water: Water[] }
/** A piece's water, or, where the map has no such piece, the larger piece round it with the part (`only`) it stands in for. */
async function pieceAt(z: number, x: number, y: number, sort: Sort): Promise<Piece & { only?: { x: number; y: number; n: number } }> {
  for (let up = 0; up <= Math.min(UP, z); up++) {
    const k = 2 ** up, n = 2 ** (z - up), px = Math.floor(x / k), py = Math.floor(y / k), water = await waterOf(z - up, ((px % n) + n) % n, py, sort);
    if (water) return { x: px, y: py, n, water, ...(up ? { only: { x, y, n: 2 ** z } } : {}) };
  }
  return { x, y, n: 2 ** z, water: [] };
}

/** The pieces of the map a picture of a box is made from: the ones the map draws at this zoom, or larger ones where those would be too many. */
export function piecesFor(merc: readonly [number, number, number, number], zoom: number): { z: number; x: number; y: number }[] {
  for (let z = Math.min(CLOSEST, Math.max(0, Math.floor(zoom))); ; z--) {
    const n = 2 ** z, x0 = Math.floor(merc[0] * n), x1 = Math.ceil(merc[2] * n), y0 = Math.max(0, Math.floor(merc[1] * n)), y1 = Math.min(n, Math.ceil(merc[3] * n));
    if (z && (x1 - x0) * (y1 - y0) > PIECES) continue;
    const out = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.push({ z, x, y });
    return out;
  }
}

/**
 * The tidal water over a box (degrees), or another `sort`, `side` px along its longer side. It is
 * made from whole pieces of the map, all of them in, so a picture is never
 * half empty; it rejects when a piece cannot be read.
 */
export async function waterShape([w, s, e, n]: BBox, zoom: number, side = 2048, sort: Sort = TIDAL): Promise<ShapeField> {
  const merc: [number, number, number, number] = [mercX(w), mercY(n), mercX(e), mercY(s)], wide = merc[2] - merc[0], tall = merc[3] - merc[1];
  const pieces = await Promise.all(piecesFor(merc, zoom).map(({ z, x, y }) => pieceAt(z, x, y, sort)));
  const k = side / Math.max(wide, tall), width = Math.max(2, Math.round(wide * k)), height = Math.max(2, Math.round(tall * k));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = 'white';
  const x = (lon: number) => (mercX(lon) - merc[0]) * k, y = (lat: number) => (mercY(lat) - merc[1]) * k;
  const fill = (list: readonly Piece[]) => {
    const paths = { sea: new Path2D(), river: new Path2D() };
    for (const p of list) for (const { has, rings } of p.water) for (const ring of rings) {
      if (!has) continue;
      ring.forEach(([a, b], i) => paths[has][i ? 'lineTo' : 'moveTo'](((p.x + a) / p.n - merc[0]) * k, ((p.y + b) / p.n - merc[1]) * k));
      paths[has].closePath();
    }
    ctx.save();
    // Pieces of the map overlap a little at their edges: holes stay holes, overlaps stay water.
    ctx.fill(paths.sea, 'nonzero');
    ctx.beginPath();
    ctx.rect(x(RIVERS[0]), y(RIVERS[3]), x(RIVERS[2]) - x(RIVERS[0]), y(RIVERS[1]) - y(RIVERS[3]));
    ctx.clip();
    ctx.fill(paths.river, 'nonzero');
    ctx.restore();
  };
  fill(pieces.filter((p) => !p.only));
  for (const p of pieces) if (p.only) {
    const { x: px, y: py, n: of } = p.only;
    ctx.save();
    ctx.beginPath();
    ctx.rect((px / of - merc[0]) * k, (py / of - merc[1]) * k, k / of, k / of);
    ctx.clip();
    fill([p]);
    ctx.restore();
  }
  const px = ctx.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4 + 3]!;
  // Safari frees a canvas late: the memory goes back now.
  canvas.width = canvas.height = 0;
  return { merc, width, height, data };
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
    try { world = await waterShape([-180, -LAT, 180, LAT], 2, 1024, sort); now(); } catch (err) { failed(err); } finally { makingWorld = false; }
  }
  return {
    /** What is held, shown again at once. */
    now,
    /** The map moves: only a view that leaves the wide picture asks for another. */
    moving(view: BBox, zoom: number) { if (!aroundBox || !holds(aroundBox, view)) void wide(view, zoom); },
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
      if (mine === seq && (!aroundBox || !holds(aroundBox, grown(view, 1)) || widthOf(aroundBox) > TOO_WIDE * widthOf(view))) await wide(view, zoom);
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
