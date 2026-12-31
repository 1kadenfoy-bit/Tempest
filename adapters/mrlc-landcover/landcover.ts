// Adapter: the National Land Cover Database of the United States (US Geological
// Survey, from Landsat pictures): what covers the ground, one class for each
// 30 m, given in the classes of Canada's map (core/landscape/plants.ts), so the
// landscapes read both countries alike.
//
// Checked Dec 31, 2026:
// - The map server of the agencies that make it (MRLC, a WMS) answers any page.
//   It draws the classes in the colours of its legend, never blended, so a
//   colour is a class; each of the three maps has its own set, read below from
//   its GetLegendGraphic answers.
// - A picture of 512 × 512 is 6 to 85 KB and took about half a second, zoomed
//   out as well. There are no caching headers: the app keeps its own copies.
// - The lower 48 states as of 2021, Alaska 2016, Hawaii 2001: the newest whole
//   maps there with these classes.
// - Public domain; the makers ask to be named.
import { COVER } from '../../core/landscape/plants';
import { US } from '../../core/sources/areas';
import { lonOf } from '../../core/geo/mercator';

export const source = {
  id: 'mrlc-landcover',
  name: 'National Land Cover Database (US)',
  provides: 'What covers the ground in the US (forest, grass, crops, wetland, tundra, rock), for the 3D landscapes',
  baseUrl: 'https://www.mrlc.gov/geoserver/mrlc_display',
  licence: 'Public domain (US Government)',
  attribution: 'Land cover: National Land Cover Database, US Geological Survey and the MRLC Consortium',
  link: 'https://www.mrlc.gov/',
  terms: 'Free to use; credit asked. Pictures are kept on the phone and asked for once',
  kind: 'terrain-zones',
  variables: ['land cover'],
  area: US,
  time: { kind: 'fixed' },
  gridKm: 0.03,
  offline: false,
} as const;

/** The database's classes as Canada's. Its open space in towns (lawns, parks, road verges) is grass; its wooded wetland is told in classOf. */
const AS: Record<number, number> = {
  11: COVER.water, 12: COVER.ice, 21: COVER.grass, 22: COVER.town, 23: COVER.town, 24: COVER.town, 31: COVER.bare,
  41: COVER.leaf, 42: COVER.needle, 43: COVER.mixed, 51: COVER.shrubTundra, 52: COVER.shrub, 71: COVER.grass, 72: COVER.grassTundra, 73: COVER.bareTundra, 74: COVER.bareTundra,
  81: COVER.grass, 82: COVER.crops, 90: COVER.wetland, 95: COVER.wetland,
};
const WOODED_WETLAND = 90;
/** South of here wooded wetland is tall leafy forest (cypress, tupelo, bottomland oak), not bog. */
const BOGS_FROM = 38;

const CLASSES = [11, 12, 21, 22, 23, 24, 31, 41, 42, 43, 51, 52, 71, 72, 73, 74, 81, 82, 90, 95];
interface Product { layer: string; colours: string }
/** The three maps, and the legend colour of each class above. */
const LOWER_48: Product = { layer: 'NLCD_2021_Land_Cover_L48', colours: '476ba0 d1ddf9 ddc9c9 d89382 ed0000 aa0000 b2ada3 68aa63 1c6330 b5c98e b0973d ccba7c e2e2c1 d1d182 99c246 82ba9e dbd83d aa7028 bad8ea 70a3ba' };
const ALASKA: Product = { layer: 'NLCD_2016_Land_Cover_AK', colours: '5475a8 d9e8ff e8d1d1 e39e8c fa0000 b50000 bdbaab 70b36b 236b3d c2d49c b0973d d7c287 eeeecc d1d182 99c246 82ba9e e6e147 b57d33 c2e1f3 7dabc2' };
const HAWAII: Product = { layer: 'NLCD_2001_Land_Cover_HI', colours: '466b9f d1def9 dec6c6 d99282 ec0000 ab0000 b3ac9f 68ab5f 1c5f2c b5c68f a6882c ccb879 e0e0c2 c6c678 99c246 78ac92 dcd93d ab7028 b5d2e6 70a3ba' };
export const productAt = (lon: number, lat: number): Product => (lat < 24 && lon < -150 ? HAWAII : lat > 50 && lon < -129.5 ? ALASKA : LOWER_48);

const legends = new Map<string, Map<number, number>>();
function legendOf(p: Product): Map<number, number> {
  let l = legends.get(p.layer);
  if (!l) legends.set(p.layer, l = new Map(p.colours.split(' ').map((c, i) => [parseInt(c, 16), CLASSES[i]!])));
  return l;
}
/** A picture's points (red, green, blue, how solid) as the database's classes; 0 where it shows none. */
export function classesIn(rgba: Uint8ClampedArray, p: Product): Uint8Array {
  const legend = legendOf(p), out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) if (rgba[i * 4 + 3]) out[i] = legend.get((rgba[i * 4]! << 16) | (rgba[i * 4 + 1]! << 8) | rgba[i * 4 + 2]!) ?? 0;
  return out;
}
/** A class of the database, at a latitude, as one of Canada's. */
export const classOf = (c: number, lat: number): number => (c === WOODED_WETLAND && lat < BOGS_FROM ? COVER.leaf : AS[c] ?? 0);

// ---- reading

const SIDE = 512, HALF = 20_037_508.342789244, PATIENCE_MS = 30_000;
/** As fine as the database is, and as far out as it is asked for whole. */
const MOST_ZOOM = 12, LEAST_ZOOM = 3;
/** The picture that shows a point for each `metres` of ground there, or finer. */
export const zoomFor = (metres: number, lat: number): number => Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, Math.ceil(Math.log2((2 * HALF * Math.cos((lat * Math.PI) / 180)) / (SIDE * metres)) - 0.05)));

export function pictureUrl(p: Product, z: number, x: number, y: number): string {
  const s = (2 * HALF) / 2 ** z, box = [-HALF + x * s, HALF - (y + 1) * s, -HALF + (x + 1) * s, HALF - y * s].map((v) => v.toFixed(3)).join(',');
  return `${source.baseUrl}/${p.layer}/wms?service=WMS&version=1.1.1&request=GetMap&layers=${p.layer}&styles=&srs=EPSG:3857&bbox=${box}&width=${SIDE}&height=${SIDE}&format=image/png&transparent=true`;
}

/** Pictures stay on the phone as they came: about 40 KB each. */
const CACHE = 'tempest-land-cover-us-v1', MOST_STORED = 200, MOST_HELD = 24;
const held = new Map<string, Promise<Uint8Array>>();

async function readPicture(p: Product, url: string): Promise<Uint8Array> {
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE).catch(() => null);
  let blob = await (await cache?.match(url).catch(() => undefined))?.blob();
  if (!blob) {
    const res = await fetch(url, { signal: AbortSignal.timeout(PATIENCE_MS) });
    // The server tells its troubles in XML, with an answer that looks well.
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/png')) throw new Error(`US land cover ${res.status}`);
    blob = await res.blob();
    if (cache) {
      await cache.put(url, new Response(blob)).catch(() => undefined);
      const keys = await cache.keys().catch(() => []);
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST_STORED)).map((r) => cache.delete(r)));
    }
  }
  const picture = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), g = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(picture, 0, 0);
  picture.close();
  return classesIn(g.getImageData(0, 0, SIDE, SIDE).data, p);
}
function picture(p: Product, z: number, x: number, y: number): Promise<Uint8Array> {
  const url = pictureUrl(p, z, x, y), had = held.get(url) ?? readPicture(p, url);
  held.delete(url);
  held.set(url, had);
  had.catch(() => { if (held.get(url) === had) held.delete(url); });
  if (held.size > MOST_HELD) held.delete(held.keys().next().value!);
  return had;
}

/**
 * Fills `out` with the class at each of `places` (longitude and latitude, one after another) that has none yet, read as
 * finely as `metres` asks. What the database does not show stays 0.
 */
export async function fillUsLandCover(places: Float64Array, metres: number, out: Uint8Array): Promise<void> {
  const wanted = new Map<string, { p: Product; z: number; x: number; y: number; at: number[] }>(), z = zoomFor(metres, places[1]!), n = 2 ** z;
  for (let i = 0; i < out.length; i++) {
    if (out[i]) continue;
    const lon = places[i * 2]!, lat = places[i * 2 + 1]!, p = productAt(lon, lat), x = Math.floor(((lon + 180) / 360) * n), y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    if (x < 0 || y < 0 || x >= n || y >= n) continue;
    const key = `${p.layer}/${x}/${y}`;
    let w = wanted.get(key);
    if (!w) wanted.set(key, w = { p, z, x, y, at: [] });
    w.at.push(i);
  }
  await Promise.all([...wanted.values()].map(async ({ p, x, y, at }) => {
    const classes = await picture(p, z, x, y), west = lonOf(x / n), width = 360 / n;
    for (const i of at) {
      const lat = places[i * 2 + 1]!, c = Math.min(SIDE - 1, Math.floor(((places[i * 2]! - west) / width) * SIDE)), r = Math.floor((((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - y) * SIDE);
      out[i] = classOf(classes[Math.min(SIDE - 1, Math.max(0, r)) * SIDE + Math.max(0, c)]!, lat);
    }
  }));
}
