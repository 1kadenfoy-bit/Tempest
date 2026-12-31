// The BC terrain zones and glaciers, read from one tile file (public/zones/terrain.pmtiles,
// built by tools/build-terrain-tiles.mjs). Each tile request reads just that piece of
// the file, so the map loads only what is on screen instead of every outline at start.
import { siteFile } from '../data/site-files';
import { PMTiles } from 'pmtiles';
import { maplibregl } from './maplibre';
import { RangeOrWholeSource } from './range-source';

export const TERRAIN_PROTOCOL = 'terrain';

let registered = false;
let archive: PMTiles | null = null;

/** One piece of the zones and glaciers; empty where there are none. */
export async function terrainPiece(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  archive ??= new PMTiles(new RangeOrWholeSource(siteFile('zones/terrain.pmtiles')));
  return (await archive.getZxy(z, x, y, signal))?.data ?? new ArrayBuffer(0);
}

/** Lets MapLibre ask for `terrain://z/x/y` tiles. Safe to call again. */
export function ensureTerrainProtocol(): void {
  if (registered || typeof document === 'undefined') return;
  registered = true;
  maplibregl.addProtocol(TERRAIN_PROTOCOL, async (params, abort) => {
    const m = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    try {
      return { data: await terrainPiece(Number(m[1]), Number(m[2]), Number(m[3]), abort.signal) };
    } catch {
      // A missing file or a cancelled read: no outlines in this piece.
      return { data: new ArrayBuffer(0) };
    }
  });
}
