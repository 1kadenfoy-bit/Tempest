// Glaciers outside BC (task 5, docs/tasks/globe.md): OpenStreetMap's glacier
// outlines from the base map's own pieces, drawn only where the BC
// government's outlines do not reach. Inside BC the government's stay the only
// glaciers (Maps rule 15).
//
// A source of its own over the same pieces (app/map/basemap-router.ts reads
// each piece once for both): a piece wholly inside BC gives nothing; one wholly
// outside is passed on as it is (the style keeps only its glaciers); one across
// BC's border keeps only the glaciers whose middle lies outside BC, on BC's
// simplified outline (core/sources/areas.ts, within about 20 km).
import { tilePlace } from '../../core/basemap/region';
import { BC } from '../../core/sources/areas';
import type { Basemap } from './basemap-router';
import { maplibregl } from './maplibre';
import { EMPTY, OSM_GLACIERS_PROTOCOL, glaciersOutsideBc } from './glacier-filter';

let registered = false;

/** Lets MapLibre ask for `osm-glaciers://z/x/y`. Safe to call again. */
export function ensureOsmGlaciersProtocol(basemap: Basemap): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(OSM_GLACIERS_PROTOCOL, async (params, abort) => {
    const m = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const place = tilePlace(BC, z, x, y);
    if (place === 'inside') return { data: EMPTY() };
    const data = await basemap.tile(z, x, y, abort.signal);
    return { data: place === 'outside' ? data : glaciersOutsideBc(data, z, x, y) };
  });
}
