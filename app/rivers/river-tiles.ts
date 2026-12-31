// The rivers of Canada and the US and the rapids of BC and the US, read from the tile files
// that come with the app (public/rivers, tools/rivers/lines.mjs and canada.mjs): for
// the map, and for the river and the rapids at the pin.
import { siteFile } from '../data/site-files';
import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { TILES } from '../../adapters/river-lines/lines';
import type { Joined } from '../../core/rivers/flow';
import type { Reach } from '../../core/rivers/network';
import type { RapidsNear } from '../../core/rivers/state';
import { maplibregl } from '../map/maplibre';
import { RangeOrWholeSource } from '../map/range-source';

export const RIVERS_PROTOCOL = 'rivers';
let archives: PMTiles[] | null = null, registered = false;

async function piece(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  archives ??= TILES.files.map((file) => new PMTiles(new RangeOrWholeSource(siteFile(file))));
  // The first that has the tile: where both reach, the United States' holds Canada's lines too, and Canada's BC's.
  for (const archive of archives) { const got = await archive.getZxy(z, x, y, signal); if (got) return got.data; }
  return new ArrayBuffer(0);
}
/** Lets MapLibre ask for `rivers://z/x/y` tiles. Safe to call again. */
export function ensureRiversProtocol(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(RIVERS_PROTOCOL, async (params, abort) => {
    const m = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    return { data: await piece(Number(m[1]), Number(m[2]), Number(m[3]), abort.signal) };
  });
}

/** A river counts, and a tap lands on it, up to this far from a place (km), or a finger's width on screen where that is more. */
const REACH_KM = 0.3;
/** Rapids are looked for this far round a place (km). */
export const RAPIDS_KM = 8;
export const GAUGES_A_REACH = 5;

const FINGER_PX = 44;

/** What its flow is worked out from, as tools/rivers/lines.mjs wrote it: a list of gauges is "number:km,number:km". */
function joinedOf(p: Record<string, number | string>): Joined | undefined {
  if (!p.m) return undefined;
  const list = (v: number | string | undefined) => (v === undefined ? [] : String(v).split(',').map((x) => { const [index, km] = x.split(':').map(Number); return { index: index!, km: km ?? 0 }; }));
  return { mean: Number(p.m) / 100, below: p.d === undefined ? null : { index: Number(p.d), km: Number(p.dk ?? 0) }, above: list(p.u), beside: list(p.v).map((g) => g.index), wide: p.x === undefined ? undefined : Number(p.x) / 10 };
}

/** The river at a place, a larger one winning from a little further, and the
 * rapids round it, nearest first. Rivers are looked for among those the map
 * draws at this zoom: zoomed out, a tap on the Fraser is the Fraser, not the
 * creek beside it that is not drawn. */
export async function riverNear(lat: number, lon: number, zoom: number): Promise<{ reach: Reach | null; at: { lat: number; lon: number } | null; rapids: RapidsNear[] }> {
  const [rivers, rapids] = await Promise.all([reachNear(lat, lon, Math.min(TILES.maxZoom, Math.max(TILES.minZoom, Math.floor(zoom))), zoom), rapidsNear(lat, lon)]);
  return { reach: rivers?.reach ?? null, at: rivers?.at ?? null, rapids };
}
/** Where on the nearest river a tap lands; null with none close enough. */
export async function riverPoint(lat: number, lon: number, zoom: number): Promise<{ lat: number; lon: number } | null> {
  const z = Math.min(TILES.maxZoom, Math.max(TILES.minZoom, Math.floor(zoom))), found = await reachNear(lat, lon, z, zoom);
  if (!found || z === TILES.maxZoom) return found?.at ?? null;
  // Zoomed out the lines are drawn with fewer points: the spot comes from the closest ones.
  return (await reachNear(found.at.lat, found.at.lon, TILES.maxZoom, zoom, found.reach.area))?.at ?? found.at;
}

/** The tiles within `km` of a place, and where it stands among them. */
function around(lat: number, lon: number, z: number, km: number) {
  const n = 2 ** z, fx = ((lon + 180) / 360) * n, fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  // Kilometres to a tile's side here.
  const side = (40_075 * Math.cos((lat * Math.PI) / 180)) / n, r = km / side, tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(fx - r); x <= Math.floor(fx + r); x++) for (let y = Math.floor(fy - r); y <= Math.floor(fy + r); y++) tiles.push({ x, y });
  const read = <T>(layer: string, each: (l: VectorTileLayer, x: number, y: number) => T): Promise<(T | null)[]> => Promise.all(tiles.map(async ({ x, y }) => {
    const data = await piece(z, x, y), l = data.byteLength ? new VectorTile(new PbfReader(data)).layers[layer] : undefined;
    return l ? each(l, x, y) : null;
  }));
  return { fx, fy, side, read };
}

async function rapidsNear(lat: number, lon: number) {
  const { fx, fy, side, read } = around(lat, lon, TILES.maxZoom, RAPIDS_KM), rapids: RapidsNear[] = [], said = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  await read(TILES.rapids, (points, x, y) => {
    for (let k = 0; k < points.length; k++) {
      const f = points.feature(k), p = f.loadGeometry()[0]![0]!, km = Math.hypot(x + p.x / f.extent - fx, y + p.y / f.extent - fy) * side;
      if (km <= RAPIDS_KM) rapids.push({ km, name: said(f.properties.name), cls: said(f.properties.cls) });
    }
  });
  return rapids.sort((a, b) => a.km - b.km);
}

async function reachNear(lat: number, lon: number, z: number, zoom: number, area?: number): Promise<{ reach: Reach; at: { lat: number; lon: number } } | null> {
  // A tile is 512 screen pixels wide at its own zoom.
  const most = Math.max(REACH_KM, (FINGER_PX / 512) * (40_075 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom);
  const { fx, fy, side, read } = around(lat, lon, z, most);
  let best: { score: number; reach: Reach; x: number; y: number } | null = null;
  await read(TILES.rivers, (lines, x, y) => {
    for (let k = 0; k < lines.length; k++) {
      const f = lines.feature(k), px = (fx - x) * f.extent, py = (fy - y) * f.extent;
      if (area !== undefined && f.properties.a !== area) continue;
      let near = Infinity, nx = 0, ny = 0;
      for (const part of f.loadGeometry()) for (let i = 1; i < part.length; i++) {
        const a = part[i - 1]!, b = part[i]!, dx = b.x - a.x, dy = b.y - a.y, t = Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const far = Math.hypot(a.x + t * dx - px, a.y + t * dy - py);
        if (far < near) { near = far; nx = x + (a.x + t * dx) / f.extent; ny = y + (a.y + t * dy) / f.extent; }
      }
      const km = (near / f.extent) * side, p = f.properties as Record<string, number>, score = km / Math.log10(p.a!);
      if (km > most || (best && score >= best.score)) continue;
      best = { score, x: nx, y: ny, reach: { area: p.a!, gauges: Array.from({ length: GAUGES_A_REACH }, (_, i) => ({ index: p[`g${i}`]!, share: p[`w${i}`]! })).filter((g) => g.index !== undefined && g.share > 0), joined: joinedOf(p) } };
    }
  });
  const got = best as { reach: Reach; x: number; y: number } | null, n = 2 ** z;
  return got && { reach: got.reach, at: { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * got.y) / n))) * 180) / Math.PI, lon: (got.x / n) * 360 - 180 } };
}
