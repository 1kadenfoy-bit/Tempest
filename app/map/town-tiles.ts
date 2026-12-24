// The built-up land and what is in it, as two sources of their own over the
// base map's pieces (app/map/town-filter.ts says why). The base map reads each
// piece once for all who ask (app/map/basemap-router.ts), and a piece without
// town is answered without reading it at all.
import type { Basemap } from './basemap-router';
import { maplibregl } from './maplibre';
import { LAND_COVER_ZOOM, TOWN_GROUND_PROTOCOL, TOWN_PROTOCOL, builtUp, townLand, townMask, type Outlines } from './town-filter';

/** Land cover pieces whose outlines are kept: the four a view can touch, and the next ones over. */
const KEPT = 9;

let registered = false;

/** Lets MapLibre ask for `town://z/x/y` and `town-ground://z/x/y`. Safe to call again. */
export function ensureTownProtocols(basemap: Basemap): void {
  if (registered) return;
  registered = true;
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
    const mask = townMask(await outlinesFor(z, x, y), z, x, y);
    if (!mask) return { data: new ArrayBuffer(0) };
    return { data: townLand(await basemap.tile(z, x, y, abort.signal), mask) };
  });
}
