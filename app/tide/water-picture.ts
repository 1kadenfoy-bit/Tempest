// The shape of the water in a box, as a picture, from the base map's own
// water. Works on the page and in a worker (water-worker.ts): the pieces of
// the map come from whoever asks (`Reader`), as only the page holds the map.
import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { BBox } from '../../core/geo/grid-request';
import { latOf, lonOf, mercX, mercY } from '../../core/geo/mercator';
import { basinAt, onRiver } from '../../core/tide/places';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';

type Ring = [number, number][];
/** A piece of the map's bytes (empty: none there). */
export type Reader = (z: number, x: number, y: number) => Promise<ArrayBuffer>;

/** What the base map calls salt water. */
export const SEA = new Set(['ocean', 'sea', 'bay', 'strait', 'fjord']);
/** Running water, by the base map's words. */
export const RUNNING = new Set(['river', 'canal']);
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
export const TIDAL: Sort = { id: 'tides', of: tidal };
/** Water that lies still enough for waves of its own: the sea, inlets and lakes, not rivers. */
export const openWaters: Sort = { id: 'open', of: (kind, detail) => (RUNNING.has(kind) || RUNNING.has(detail) ? null : 'sea') };
/** Lakes alone. */
export const lakes: Sort = { id: 'lakes', of: (kind, detail, outline) => (SEA.has(kind) || SEA.has(detail) ? null : openWaters.of(kind, detail, outline)) };
/** Every sort, by its name: a worker is told the name. */
export const SORTS: readonly Sort[] = [TIDAL, openWaters, lakes];

/** Pieces of the map read for one picture, at most: the picture shows no more than they hold. */
const PIECES = 16;
/** The map's closest pieces. */
const CLOSEST = 15;
/** Pieces whose water is kept, for the next picture over the same place. */
const KEPT = 96;

interface Water { has: 'sea' | 'river' | null; rings: Ring[] }
const kept = new Map<string, Promise<Water[] | null>>();

/** The water of a piece of the map, sorted (null: another sort), its corners in shares of the piece; null where the map has no such piece. */
export function waterOf(z: number, x: number, y: number, sort: Sort, read: Reader): Promise<Water[] | null> {
  const key = `${sort.id}/${z}/${x}/${y}`;
  let p = kept.get(key);
  kept.delete(key);
  if (!p) {
    p = read(z, x, y).then((data) => {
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

/** How many zooms up a missing piece is looked for in a larger one. */
const UP = 4;
interface Piece { x: number; y: number; n: number; water: Water[] }
/** A piece's water, or, where the map has no such piece, the larger piece round it with the part (`only`) it stands in for. */
async function pieceAt(z: number, x: number, y: number, sort: Sort, read: Reader): Promise<Piece & { only?: { x: number; y: number; n: number } }> {
  for (let up = 0; up <= Math.min(UP, z); up++) {
    const k = 2 ** up, n = 2 ** (z - up), px = Math.floor(x / k), py = Math.floor(y / k), water = await waterOf(z - up, ((px % n) + n) % n, py, sort, read);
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
export async function drawnShape([w, s, e, n]: BBox, zoom: number, side: number, sort: Sort, read: Reader): Promise<ShapeField> {
  const merc: [number, number, number, number] = [mercX(w), mercY(n), mercX(e), mercY(s)], wide = merc[2] - merc[0], tall = merc[3] - merc[1];
  const pieces = await Promise.all(piecesFor(merc, zoom).map(({ z, x, y }) => pieceAt(z, x, y, sort, read)));
  const k = side / Math.max(wide, tall), width = Math.max(2, Math.round(wide * k)), height = Math.max(2, Math.round(tall * k));
  // Older Safari has no canvas away from the page; there the page itself draws.
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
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

