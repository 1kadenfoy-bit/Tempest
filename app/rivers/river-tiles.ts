// The rivers and rapids of BC, read from the one tile file that comes with the
// app (public/rivers/rivers.pmtiles, tools/rivers/build.mjs): for the map, and
// for the river and the rapids at the pin.
import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { TILES } from '../../adapters/river-lines/lines';
import type { Reach } from '../../core/rivers/network';
import { maplibregl } from '../map/maplibre';
import { RangeOrWholeSource } from '../map/range-source';

export const RIVERS_PROTOCOL = 'rivers';
let archive: PMTiles | null = null, registered = false;

async function piece(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  archive ??= new PMTiles(new RangeOrWholeSource(new URL(TILES.file, document.baseURI).href));
  return (await archive.getZxy(z, x, y, signal))?.data ?? new ArrayBuffer(0);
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

/** The river nearest a place counts up to this far (km). */
const REACH_KM = 3;
/** Rapids are looked for this far round a place (km). */
export const RAPIDS_KM = 8;
export const GAUGES_A_REACH = 5;

/** A finger lands this near (screen pixels) the line it was meant for. */
const FINGER_PX = 16;

/** The river at a place, a larger one winning from a little further, and the
 * rapids round it, nearest first. Rivers are looked for among those the map
 * draws at this zoom: zoomed out, a tap on the Fraser is the Fraser, not the
 * creek beside it that is not drawn. */
export async function riverNear(lat: number, lon: number, zoom: number): Promise<{ reach: Reach | null; rapids: { km: number; name?: string | undefined }[] }> {
  const [rivers, rapids] = await Promise.all([reachNear(lat, lon, Math.min(TILES.maxZoom, Math.max(TILES.minZoom, Math.floor(zoom))), zoom), rapidsNear(lat, lon)]);
  return { reach: rivers, rapids };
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
  const { fx, fy, side, read } = around(lat, lon, TILES.maxZoom, RAPIDS_KM), rapids: { km: number; name?: string | undefined }[] = [];
  await read(TILES.rapids, (points, x, y) => {
    for (let k = 0; k < points.length; k++) {
      const f = points.feature(k), p = f.loadGeometry()[0]![0]!, km = Math.hypot(x + p.x / f.extent - fx, y + p.y / f.extent - fy) * side;
      if (km <= RAPIDS_KM) rapids.push({ km, name: typeof f.properties.name === 'string' ? f.properties.name : undefined });
    }
  });
  return rapids.sort((a, b) => a.km - b.km);
}

async function reachNear(lat: number, lon: number, z: number, zoom: number): Promise<Reach | null> {
  // A tile is 512 screen pixels wide at its own zoom.
  const most = Math.max(REACH_KM, (FINGER_PX / 512) * (40_075 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom);
  const { fx, fy, side, read } = around(lat, lon, z, most);
  let best: { score: number; reach: Reach } | null = null;
  await read(TILES.rivers, (lines, x, y) => {
    for (let k = 0; k < lines.length; k++) {
      const f = lines.feature(k), px = (fx - x) * f.extent, py = (fy - y) * f.extent;
      let near = Infinity;
      for (const part of f.loadGeometry()) for (let i = 1; i < part.length; i++) {
        const a = part[i - 1]!, b = part[i]!, dx = b.x - a.x, dy = b.y - a.y, t = Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
        near = Math.min(near, Math.hypot(a.x + t * dx - px, a.y + t * dy - py));
      }
      const km = (near / f.extent) * side, p = f.properties as Record<string, number>, score = km / Math.log10(p.a!);
      if (km > most || (best && score >= best.score)) continue;
      best = { score, reach: { area: p.a!, gauges: Array.from({ length: GAUGES_A_REACH }, (_, i) => ({ index: p[`g${i}`]!, share: p[`w${i}`]! })).filter((g) => g.index !== undefined && g.share > 0) } };
    }
  });
  return (best as { reach: Reach } | null)?.reach ?? null;
}
