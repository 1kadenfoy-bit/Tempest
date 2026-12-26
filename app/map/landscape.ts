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
import type { Map as MapLibreMap, RasterTileSource, StyleSpecification } from 'maplibre-gl';
import { S } from '../state';
import { latOf, lonOf } from '../../core/geo/mercator';
import { treelineAt, type Season } from '../../core/landscape/regions';
import type { TreeTile } from '../../core/trees/trees';
import { CANADA } from '../../core/sources/areas';
import { areaContains } from '../../core/sources/area';
import { savedOnlyActive } from '../data/connection';
import { tileHeights, type Heights } from './elevation';
import { CROP_SLOT, groundPalette, SLOTS, woodsPalette } from './landscape-colours';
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
    worker!.postMessage({ ...what, id, regions: regionsUrl(), heights, heightsSide: heightsSide(what.z), treeline: treelineAt(lat, lon) } satisfies LandscapeAsk & { id: number });
  });
}

/** Subalpine larches: the southern Rockies, the Purcells and the Cascades. */
const larchesAt = (lat: number, lon: number) => lat < 51.8 && lon > -121 && lon < -113.5;

/** Heights are read from terrain pieces of this zoom, some 25 m a pixel here, and handed on this fine; pieces of wide country finer, as mountains are small there. */
const HEIGHTS_ZOOM = 11, HEIGHTS_SIDE = 64, HEIGHTS_SIDE_WIDE = 256, WIDE_ZOOM = 10;
const heightsSide = (z: number) => (z < WIDE_ZOOM ? HEIGHTS_SIDE_WIDE : HEIGHTS_SIDE);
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
  const side = heightsSide(z), out = new Float32Array(side * side), w = from.width / k, x0 = (x - tx * k) * w, y0 = (y - ty * k) * w;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) out[j * side + i] = from.data[Math.floor(y0 + ((j + 0.5) / side) * w) * from.width + Math.floor(x0 + ((i + 0.5) / side) * w)]!;
  return out;
}

/** What stands on a piece of the map; `clear`: keep its roads, houses and water free. */
export async function plantsOver(z: number, x: number, y: number, o: { small: boolean; season: Season; most: number; clear: boolean }): Promise<TreeTile> {
  const n = 2 ** z, map = o.clear ? await S.basemap.tile(z, x, y).catch(() => null) : null;
  const a = await ask({ what: 'plants', z, x, y, small: o.small, season: o.season, most: o.most, larches: larchesAt(latOf((y + 0.5) / n), lonOf((x + 0.5) / n)), map });
  return a.plants!;
}

// ---- the ground

const PROTOCOL = 'tempest-land', SOURCE = 'landscape', WOODS_SOURCE = 'landscape-woods';
/**
 * The pieces made, at every zoom up to 25 m a pixel here, as fine as the land cover is: the ground keeps its colours all
 * the way out (Kaden, Dec 24 2026: "the base color should stay as you go farther out").
 */
const MAX_ZOOM = 12, TILE_PX = 256;
/** Seen from further than this the treetops are drawn over the snow; closer, the trees themselves take over by the second zoom. */
const WOODS_ZOOM: readonly [number, number] = [12.8, 14.5];
/** Pictures of the treetops waiting to be asked for: they are made along with the ground's. */
const MOST_WAITING = 12;
const SETTLE_MS = 300, AGAIN_MS = 30_000;
/** Pieces this many zooms further out than the map are at the horizon: what they lack is not seen. */
const NEAR_PIECES = 2;
/** Pieces remembered as not covering their ground. */
const MOST_OPEN = 200;

class GroundCover {
  private map: MapLibreMap | null = null;
  private wanted = true;
  private palette: Uint8Array | null = null;
  private treetops: Uint8Array | null = null;
  private said = '';
  private timer = 0;
  private version = 0;
  /** When a piece last could not be made: asked for again a while later, not at once. */
  private missed = 0;

  /** Pieces the picture leaves some ground of uncovered, or that could not be made: their zoom and box. */
  private readonly open = new Map<string, { z: number; box: [number, number, number, number] }>();
  private reviewing = 0;

  attach(map: MapLibreMap): void {
    if (!threeDHere()) return;
    this.map = map;
    maplibregl.addProtocol(PROTOCOL, async (req) => {
      const m = /\/\/(ground|woods)\/(\d+\/(\d+)\/(\d+)\/(\d+))$/.exec(req.url);
      if (!m) throw new Error(`not a landscape piece: ${req.url}`);
      try {
        const a = await this.piece(m[2]!, m[1]!, Number(m[3]), Number(m[4]), Number(m[5]));
        this.covers(Number(m[3]), Number(m[4]), Number(m[5]), !a.gaps);
        return { data: await createImageBitmap(new ImageData((m[1] === 'woods' ? a.woods : a.ground) as Uint8ClampedArray<ArrayBuffer>, TILE_PX, TILE_PX)) };
      } catch (err) {
        this.covers(Number(m[3]), Number(m[4]), Number(m[5]), false);
        // Told as an absent piece: the map keeps its own ground there.
        if (!this.missed) { this.missed = Date.now(); window.setTimeout(() => this.later(), AGAIN_MS + SETTLE_MS); }
        throw Object.assign(err instanceof Error ? err : new Error(String(err)), { status: 404 });
      }
    });
    S.cursor.subscribe(() => this.later());
    onSeason(() => this.draw());
    map.on('moveend', () => { this.later(); this.showUnder(); });
    this.draw();
    this.showUnder();
  }

  /** The ground and the treetops of a piece are made in one go: the first of the two asked for leaves the other's here. */
  private readonly made = new Map<string, { by: string; both: Promise<LandscapeAnswer> }>();
  private piece(key: string, kind: string, z: number, x: number, y: number): Promise<LandscapeAnswer> {
    const had = this.made.get(key), { palette, treetops } = this;
    if (had && had.by !== kind) { this.made.delete(key); return had.both; }
    if (!palette || !treetops) return Promise.reject(new Error('no colours for the ground yet'));
    const both = ask({ what: 'ground', z, x, y, palette, treetops, slots: SLOTS, cropSlot: CROP_SLOT, side: TILE_PX });
    this.made.set(key, { by: kind, both });
    both.catch(() => this.made.delete(key));
    if (this.made.size > MOST_WAITING) this.made.delete(this.made.keys().next().value!);
    return both;
  }

  private later(): void {
    this.timer ||= window.setTimeout(() => { this.timer = 0; this.draw(); }, SETTLE_MS);
  }

  /** `on`: the landscapes are wanted. `flat`: the map's own ground is (not the satellite picture). */
  setShown(map: MapLibreMap, on: boolean, flat: boolean): void {
    this.wanted = on;
    this.flat = flat;
    this.showUnder(map);
    this.draw();
  }
  private flat = true;

  /** The base map's style as the app opens: the finer flat ground is left out where the landscapes are about to cover it. */
  startStyle(style: StyleSpecification, at: [number, number]): StyleSpecification {
    if (!threeDHere() || !navigator.onLine || savedOnlyActive() || !areaContains(CANADA, ...at)) return style;
    const under: readonly string[] = L.underLand;
    return { ...style, layers: style.layers.map((l) => (under.includes(l.id) ? { ...l, layout: { ...l.layout, visibility: 'none' } } as typeof l : l)) };
  }

  /** A piece came, or did not: whether it hides all the ground under it. */
  private covers(z: number, x: number, y: number, whole: boolean): void {
    const key = `${z}/${x}/${y}`, n = 2 ** z;
    if (whole ? !this.open.delete(key) : this.open.has(key)) return;
    if (!whole) {
      this.open.set(key, { z, box: [lonOf(x / n), latOf((y + 1) / n), lonOf((x + 1) / n), latOf(y / n)] });
      if (this.open.size > MOST_OPEN) this.open.delete(this.open.keys().next().value!);
    }
    this.reviewing ||= window.setTimeout(() => { this.reviewing = 0; this.showUnder(); }, SETTLE_MS);
  }

  /** Whether the landscapes' ground hides everything under it in this view, or will once its pieces are in. */
  private hidesGround(map: MapLibreMap): boolean {
    if (!this.map || !this.wanted || !navigator.onLine || savedOnlyActive()) return false;
    const c = map.getCenter().wrap(), b = map.getBounds(), near = Math.min(MAX_ZOOM, Math.floor(map.getZoom())) - NEAR_PIECES;
    if (!areaContains(CANADA, c.lng, c.lat)) return false;
    const [w, s, e, n] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    return ![...this.open.values()].some(({ z, box }) => z >= near && box[0] < e && box[2] > w && box[1] < n && box[3] > s);
  }

  /**
   * The finer parts of the flat ground are drawn only where the picture leaves them in sight. Under it they were a dozen
   * layers and two sources loaded, cut and painted for every piece of the map, and never seen (Kaden, Dec 26 2026).
   * The flat colours stay: they are what shows until the picture is in.
   */
  private showUnder(map: MapLibreMap | null = this.map): void {
    if (!map) return;
    const to = this.flat && !this.hidesGround(map) ? 'visible' : 'none';
    for (const id of L.underLand) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', to);
  }

  /** Draws the ground as it stands: after a change of the season, the theme or the switch. */
  draw(): void {
    const map = this.map;
    if (!map || !map.getLayer(L.cliffs)) return;
    for (const id of [L.land, L.woods]) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', this.wanted ? 'visible' : 'none');
    if (!this.wanted) return;
    const theme = mapTheme(), palette = groundPalette(theme, lookNow), key = palette.join(), again = this.missed > 0 && Date.now() - this.missed > AGAIN_MS;
    if (key === this.said && !again) return;
    this.said = key;
    this.missed = 0;
    this.palette = palette;
    this.treetops = woodsPalette(theme, palette);
    this.made.clear();
    this.version++;
    for (const [id, kind] of [[SOURCE, 'ground'], [WOODS_SOURCE, 'woods']] as const) {
      const tiles = [`${PROTOCOL}://${kind}/${this.version}/{z}/{x}/{y}`], source = map.getSource(id) as RasterTileSource | undefined;
      if (source) source.setTiles(tiles);
      else map.addSource(id, { type: 'raster', tiles, tileSize: 512, maxzoom: MAX_ZOOM });
    }
    if (map.getLayer(L.land)) return;
    map.addLayer({ id: L.land, type: 'raster', source: SOURCE, paint: { 'raster-fade-duration': 0 } }, map.getLayer('glaciers-osm') ? 'glaciers-osm' : L.cliffs);
    // Over the snow, which goes in under the cliffs too (app/map/snow.ts keeps under this layer).
    map.addLayer({
      id: L.woods, type: 'raster', source: WOODS_SOURCE, maxzoom: WOODS_ZOOM[1],
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], WOODS_ZOOM[0], 1, WOODS_ZOOM[1], 0], 'raster-fade-duration': 0 },
    }, L.cliffs);
  }
}
export const groundCover = new GroundCover();
