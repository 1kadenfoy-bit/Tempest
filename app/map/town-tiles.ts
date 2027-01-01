// The built-up land and what is in it, as two sources of their own over the
// base map's pieces (app/map/town-filter.ts says why). The base map reads each
// piece once for all who ask (app/map/basemap-router.ts).
import type { Basemap } from './basemap-router';
import { maplibregl } from './maplibre';
import { LAND_COVER_ZOOM, TOWN_GROUND_PROTOCOL, TOWN_PROTOCOL, builtUp, coverMask, townLand, type Outlines } from './town-filter';
import type { Merc, TownPiece, TownPieces } from './town-picture';

/** Land cover pieces whose outlines are kept: the four a view can touch, and the next ones over. */
const KEPT = 9;
/** The pieces read for a picture of a hike: its surroundings are a few of them, with the blocks still whole. */
const PICTURE_ZOOM = 11;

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

/** The pieces of the map that say where the ground in a box (Mercator, 0 to 1) is town and water (town-picture.ts); null before there is a map. */
export async function townPieces(merc: Merc): Promise<TownPieces | null> {
  if (!pieces) return null;
  const basemap = pieces, [x0, y0, x1, y1] = merc;
  const read = (z: number): Promise<TownPiece[]> => {
    const n = 2 ** z, asks: Promise<TownPiece>[] = [];
    for (let y = Math.floor(y0 * n); y < y1 * n; y++) for (let x = Math.floor(x0 * n); x < x1 * n; x++) asks.push(basemap.tile(z, x, y).then((data) => ({ x, y, n, data })));
    return Promise.all(asks);
  };
  const [cover, near] = await Promise.all([read(LAND_COVER_ZOOM), read(PICTURE_ZOOM)]);
  return { cover, near };
}
