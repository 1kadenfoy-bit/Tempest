// The landscapes (Maps section): the ground's colours and what stands on it,
// where each really is (Kaden, Dec 24 2026: "I like all of those! Implement
// them!"). What covers the ground comes from the 2020 Land Cover of Canada
// (adapters/nrcan-landcover), the landscape around it from the world's
// ecoregions (core/landscape/regions.ts), and the season from the day on the
// time line. The work is done in a worker; this file asks it, and draws the
// ground as a picture under the snow. The plants are app/map/trees-3d.ts's.
//
// Drawn in 3D only, like the snow: one more picture over the whole screen is
// too much for a machine without a graphics chip.
import type { Map as MapLibreMap, RasterTileSource } from 'maplibre-gl';
import { S } from '../state';
import { bandsAt } from '../../core/elevation/bands';
import { latOf, lonOf } from '../../core/geo/mercator';
import type { Season } from '../../core/landscape/regions';
import type { TreeTile } from '../../core/trees/trees';
import { savedOnlyActive } from '../data/connection';
import { tileHeights, type Heights } from './elevation';
import { CROP_SLOT, groundPalette, SLOTS } from './landscape-colours';
import type { LandscapeAnswer, LandscapeAsk } from './landscape-worker';
import { L } from './layer-ids';
import { mapTheme } from './map-theme';
import { maplibregl } from './maplibre';
import { lookNow, onSeason } from './season';
import { threeDHere } from './three-d';

export const regionsUrl = () => new URL('landscape/regions.bin', document.baseURI).href;

// ---- the worker

type Unsent<T> = T extends unknown ? Omit<T, 'regions' | 'heights' | 'heightsSide' | 'treeline'> : never;
let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (a: LandscapeAnswer) => void; failed: (e: Error) => void }>();

async function ask(what: Unsent<LandscapeAsk>): Promise<LandscapeAnswer> {
  if (!navigator.onLine || savedOnlyActive()) throw new Error('no connection for the land cover');
  const heights = await heightsOver(what.z, what.x, what.y);
  if (!worker) {
    worker = new Worker(new URL('./landscape-worker.ts', import.meta.url), { type: 'module', name: 'landscapes' });
    worker.onmessage = (e: MessageEvent<LandscapeAnswer>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error) w?.failed(new Error(e.data.error)); else w?.done(e.data);
    };
  }
  const id = ++asked, n = 2 ** what.z, lat = latOf((what.y + 0.5) / n), lon = lonOf((what.x + 0.5) / n);
  return new Promise((done, failed) => {
    waiting.set(id, { done, failed });
    worker!.postMessage({ ...what, id, regions: regionsUrl(), heights, heightsSide: HEIGHTS_SIDE, treeline: treelineAt(lat, lon) } satisfies LandscapeAsk & { id: number });
  });
}

/** Where the trees stop (m): the app's typical figures for the western mountains; further east the land cover alone tells. */
const treelineAt = (lat: number, lon: number) => (lon < -113 ? bandsAt(lat, lon).alpineBottom : 9000);
/** Subalpine larches: the southern Rockies, the Purcells and the Cascades. */
const larchesAt = (lat: number, lon: number) => lat < 51.8 && lon > -121 && lon < -113.5;

/** Heights are read from terrain pieces of this zoom, some 25 m a pixel here, and handed on this fine. */
const HEIGHTS_ZOOM = 11, HEIGHTS_SIDE = 64;
const pieces = new Map<string, Promise<Heights | null>>();
async function heightsOver(z: number, x: number, y: number): Promise<Float32Array | null> {
  const up = Math.max(0, z - HEIGHTS_ZOOM), k = 2 ** up, tz = z - up, tx = Math.floor(x / k), ty = Math.floor(y / k), key = `${tz}/${tx}/${ty}`;
  const p = pieces.get(key) ?? tileHeights(tz, tx, ty);
  pieces.delete(key);
  pieces.set(key, p);
  p.catch(() => pieces.delete(key));
  if (pieces.size > 4) pieces.delete(pieces.keys().next().value!);
  const from = await p.catch(() => null);
  if (!from) return null;
  const out = new Float32Array(HEIGHTS_SIDE * HEIGHTS_SIDE), w = from.width / k, x0 = (x - tx * k) * w, y0 = (y - ty * k) * w;
  for (let j = 0; j < HEIGHTS_SIDE; j++) for (let i = 0; i < HEIGHTS_SIDE; i++) out[j * HEIGHTS_SIDE + i] = from.data[Math.floor(y0 + ((j + 0.5) / HEIGHTS_SIDE) * w) * from.width + Math.floor(x0 + ((i + 0.5) / HEIGHTS_SIDE) * w)]!;
  return out;
}

/** What stands on a piece of the map; `clear`: keep its roads, houses and water free. */
export async function plantsOver(z: number, x: number, y: number, o: { small: boolean; season: Season; most: number; clear: boolean }): Promise<TreeTile> {
  const n = 2 ** z, map = o.clear ? await S.basemap.tile(z, x, y).catch(() => null) : null;
  const a = await ask({ what: 'plants', z, x, y, small: o.small, season: o.season, most: o.most, larches: larchesAt(latOf((y + 0.5) / n), lonOf((x + 0.5) / n)), map });
  return a.plants!;
}

// ---- the ground

const PROTOCOL = 'tempest-land', SOURCE = 'landscape';
/** The pieces made: 100 m to 25 m a pixel here, as fine as the land cover is. */
const FROM_ZOOM = 9, MAX_ZOOM = 12, TILE_PX = 256;
const FULL = 1;
const SETTLE_MS = 300, AGAIN_MS = 30_000;

class GroundCover {
  private map: MapLibreMap | null = null;
  private wanted = true;
  private palette: Uint8Array | null = null;
  private said = '';
  private timer = 0;
  private version = 0;
  /** When a piece last could not be made: asked for again a while later, not at once. */
  private missed = 0;

  attach(map: MapLibreMap): void {
    if (!threeDHere()) return;
    this.map = map;
    maplibregl.addProtocol(PROTOCOL, async (req) => {
      const m = /(\d+)\/(\d+)\/(\d+)$/.exec(req.url), palette = this.palette;
      if (!m || !palette) throw new Error(`not a landscape piece: ${req.url}`);
      try {
        const a = await ask({ what: 'ground', z: Number(m[1]), x: Number(m[2]), y: Number(m[3]), palette, slots: SLOTS, cropSlot: CROP_SLOT, side: TILE_PX });
        return { data: await createImageBitmap(new ImageData(a.ground as Uint8ClampedArray<ArrayBuffer>, TILE_PX, TILE_PX)) };
      } catch (err) {
        // Told as an absent piece: the map keeps its own ground there.
        if (!this.missed) { this.missed = Date.now(); window.setTimeout(() => this.later(), AGAIN_MS + SETTLE_MS); }
        throw Object.assign(err instanceof Error ? err : new Error(String(err)), { status: 404 });
      }
    });
    S.cursor.subscribe(() => this.later());
    onSeason(() => this.draw());
    map.on('moveend', () => this.later());
    this.draw();
  }

  private later(): void {
    this.timer ||= window.setTimeout(() => { this.timer = 0; this.draw(); }, SETTLE_MS);
  }

  setShown(on: boolean): void { this.wanted = on; this.draw(); }

  /** Draws the ground as it stands: after a change of the season, the theme or the switch. */
  draw(): void {
    const map = this.map;
    if (!map || !map.getLayer(L.cliffs)) return;
    if (map.getLayer(L.land)) map.setLayoutProperty(L.land, 'visibility', this.wanted ? 'visible' : 'none');
    if (!this.wanted || map.getZoom() < FROM_ZOOM) return;
    const theme = mapTheme(), palette = groundPalette(theme, lookNow), key = palette.join(), again = this.missed > 0 && Date.now() - this.missed > AGAIN_MS;
    if (key === this.said && !again) return;
    this.said = key;
    this.missed = 0;
    this.palette = palette;
    const tiles = [`${PROTOCOL}://${++this.version}/{z}/{x}/{y}`];
    const source = map.getSource(SOURCE) as RasterTileSource | undefined;
    if (source) { source.setTiles(tiles); return; }
    map.addSource(SOURCE, { type: 'raster', tiles, tileSize: 512, minzoom: FROM_ZOOM, maxzoom: MAX_ZOOM });
    map.addLayer({
      id: L.land, type: 'raster', source: SOURCE, minzoom: FROM_ZOOM,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], FROM_ZOOM, 0, FROM_ZOOM + 1.5, FULL], 'raster-fade-duration': 0 },
    }, map.getLayer('glaciers-osm') ? 'glaciers-osm' : L.cliffs);
  }
}
export const groundCover = new GroundCover();
