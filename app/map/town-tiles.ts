// The built-up land and what is in it, as two sources of their own over the
// base map's pieces (app/map/town-filter.ts says why). The base map reads each
// piece once for all who ask (app/map/basemap-router.ts).
import type { Basemap } from './basemap-router';
import { maplibregl } from './maplibre';
import { LAND_COVER_ZOOM, TOWN_GROUND_PROTOCOL, TOWN_PROTOCOL, builtUp, coverMask, townLand, townOutlines, type Outlines } from './town-filter';

/** Land cover pieces whose outlines are kept: the four a view can touch, and the next ones over. */
const KEPT = 9;

let pieces: Basemap | null = null;

/** A piece of the base map as it is drawn, for anything that asks what the map shows at a place. */
export const mapPiece = (z: number, x: number, y: number): Promise<ArrayBuffer> => (pieces ? pieces.tile(z, x, y) : Promise.reject(new Error('no map yet')));

/** Lets MapLibre ask for `town://z/x/y` and `town-ground://z/x/y`. Safe to call again. */
export function ensureTownProtocols(basemap: Basemap): void {
  if (pieces) return;
  pieces = basemap;
  const place = (url: string): [number, number, number] => {
    const m = /(\d+)\/(\d+)\/(\d+)$/.exec(url);
    if (!m) throw new Error(`bad tile url ${url}`);
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const known = new Map<string, Promise<Outlines>>();
  /** The outlines of the land cover piece around a piece. Not cancelled with one asker: its neighbours want it too. */
  const outlinesFor = (z: number, x: number, y: number): Promise<Outlines> => {
    const k = 2 ** (z - LAND_COVER_ZOOM), px = Math.floor(x / k), py = Math.floor(y / k), key = `${px}/${py}`;
    let p = known.get(key);
    known.delete(key);
    p ??= basemap.tile(LAND_COVER_ZOOM, px, py).then((d) => builtUp(d).outlines);
    p.catch(() => known.delete(key));
    known.set(key, p);
    if (known.size > KEPT) known.delete(known.keys().next().value!);
    return p;
  };
  maplibregl.addProtocol(TOWN_GROUND_PROTOCOL, async (params, abort) => {
    const [z, x, y] = place(params.url);
    return { data: builtUp(await basemap.tile(z, x, y, abort.signal)).data };
  });
  maplibregl.addProtocol(TOWN_PROTOCOL, async (params, abort) => {
    const [z, x, y] = place(params.url);
    const [outlines, data] = await Promise.all([outlinesFor(z, x, y), basemap.tile(z, x, y, abort.signal)]);
    return { data: townLand(data, coverMask(outlines, z, x, y), z, y) };
  });
}

/** The pieces read for a picture of a hike: its surroundings are a few of them, with the blocks still whole. */
const PICTURE_ZOOM = 11;
/** How wide the edge of a block is drawn (m): over the streets around it, and the blocks known by their buildings alone. */
const STREETS_M = 320;

/**
 * Where the ground is town and where it is water (Routes, the pictures of the
 * hikes): 0 to 255 for each, on a grid of `width` by `height` over a box in
 * Mercator (0 to 1).
 */
export async function townAndWater(merc: readonly [number, number, number, number], width: number, height: number, metresPerCell: number): Promise<{ town: Uint8Array; water: Uint8Array } | null> {
  if (!pieces) return null;
  const basemap = pieces, [x0, y0, x1, y1] = merc;
  const read = <T>(z: number, of: (data: ArrayBuffer) => T): Promise<(T & { x: number; y: number; n: number })[]> => {
    const n = 2 ** z, asks: Promise<T & { x: number; y: number; n: number }>[] = [];
    for (let y = Math.floor(y0 * n); y < y1 * n; y++) for (let x = Math.floor(x0 * n); x < x1 * n; x++) asks.push(basemap.tile(z, x, y).then((d) => ({ ...of(d), x, y, n })));
    return Promise.all(asks);
  };
  const [cover, near] = await Promise.all([read(LAND_COVER_ZOOM, builtUp), read(PICTURE_ZOOM, townOutlines)]);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.lineJoin = 'round';
  g.lineWidth = STREETS_M / metresPerCell;
  const path = (p: { x: number; y: number; n: number }, rings: Outlines) => {
    g.beginPath();
    for (const ring of rings) {
      ring.forEach((q, i) => g[i ? 'lineTo' : 'moveTo']((((p.x + q.x) / p.n - x0) / (x1 - x0)) * width, (((p.y + q.y) / p.n - y0) / (y1 - y0)) * height));
      g.closePath();
    }
    g.fill('evenodd');
  };
  const read255 = () => { const { data } = g.getImageData(0, 0, width, height); return Uint8Array.from({ length: width * height }, (_, k) => data[k * 4 + 3]!); };
  for (const p of cover) path(p, p.outlines);
  for (const p of near) for (const b of p.blocks) { path(p, b); g.stroke(); }
  g.globalCompositeOperation = 'destination-out';
  for (const p of near) for (const b of p.greens) path(p, b);
  const town = read255();
  g.clearRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
  for (const p of near) for (const b of p.water) path(p, b);
  return { town, water: read255() };
}
