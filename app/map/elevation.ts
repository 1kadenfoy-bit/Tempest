// Ground elevation at a point, read from the same Mapterhorn terrain tiles the
// hillshade uses (zoom 12, about 12 m per pixel here).
//
// One reader (Performance task 4, Dec 11): the heights come from the map's own
// terrain worker (maplibre-contour, app/map/terrain.ts), which already
// downloads, decodes and keeps these tiles for the hillshade, the contours and
// 3D. Until then the app downloaded and decoded each tile a second time, on
// the main thread (on the phone tour, 380 pictures and 5 s of stops), and kept
// 40 of them (42 MB). The worker decodes the same way (the picture drawn on a
// canvas, then height = red × 256 + green + blue / 256 − 32768), so the heights
// are the same. Where the worker cannot give a tile (its download failed, as
// offline where only the page reaches the saved copies), it is read here as
// before.
import type { GroundRange } from '../../core/elevation/bands';
import { pixelAt, terrariumElevation } from '../../core/geo/terrain';
import { mercX, mercY } from '../../core/geo/mercator';
import { terrainSource } from './terrain-source';
import { stopwatch } from '../../core/perf/stopwatch';

const Z = 12;
const SIZE = 512;

/** The map's terrain worker: decoded heights, one tile at a time (maplibre-contour's DemSource). */
export interface HeightTiles {
  getDemTile(z: number, x: number, y: number): Promise<{ width: number; height: number; data: Float32Array }>;
}
let mapTiles: HeightTiles | null = null;
let closeTiles: HeightTiles | null = null;
/** The map's terrain worker, once the map has its terrain (app/map/terrain.ts); `close` reads past zoom 12. */
export function readHeightsFrom(tiles: HeightTiles, close: HeightTiles): void {
  mapTiles = tiles;
  closeTiles = close;
}

export interface Heights { width: number; data: Float32Array }

/**
 * One terrain tile's heights; null where Mapterhorn has no tile: the open sea
 * (it answers 404 there, checked Dec 5 off California and in the open
 * Pacific), read as sea level. Lakes and the coast have tiles, with the water's
 * own surface height. Before Dec 5 a pin on the open sea waited for a height
 * for good (Kaden: "the pin should just use the elevation of that body of water").
 */
export async function tileHeights(z: number, x: number, y: number): Promise<Heights | null> {
  // Past the 180° line the tiles go round again (a mosaic keeps the screen's own columns).
  const n = 2 ** z;
  const wx = ((x % n) + n) % n;
  const tiles = z > Z ? closeTiles : mapTiles;
  if (tiles) {
    const w0 = stopwatch.start();
    try {
      const t = await tiles.getDemTile(z, wx, y);
      stopwatch.stop('Terrain heights: from the map\'s terrain worker', w0, 'wait');
      return { width: t.width, data: t.data };
    } catch (err) {
      if (/Bad response: 404\b/.test(String(err))) return null;
      // Read here instead (below).
    }
  }
  return ownTile(z, wx, y);
}

/** A tile downloaded and decoded here, as before Dec 11: without the map's terrain, or when its worker could not get it. */
async function ownTile(z: number, x: number, y: number): Promise<Heights | null> {
  const url = terrainSource.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const w0 = stopwatch.start();
  const res = await fetch(url, { mode: 'cors' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`terrain ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  stopwatch.stop('Terrain heights: download a picture', w0, 'wait');
  const t0 = stopwatch.start();
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  // Let go of the decoded picture and the canvas now (Performance task 16): Safari's clean-up does not
  // see their size, so without this each held about 1 MB until it happened to run.
  const width = bmp.width;
  bmp.close();
  canvas.width = canvas.height = 0;
  const data = new Float32Array(d.length / 4);
  for (let i = 0; i < data.length; i++) data[i] = terrariumElevation(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!);
  stopwatch.stop('Terrain heights: unpack a picture', t0);
  return { width, data };
}

/**
 * The few tiles points were last read from (the pin, the model's ground near
 * it): a pin's 49 samples fall on one to four tiles. Mosaics read the worker,
 * which keeps the tiles itself.
 */
const pointTiles = new Map<string, Promise<Heights | null>>();
function pointTile(z: number, x: number, y: number): Promise<Heights | null> {
  const key = `${z}/${x}/${y}`;
  let p = pointTiles.get(key);
  if (!p) {
    p = tileHeights(z, x, y);
    p.catch(() => pointTiles.delete(key));
    pointTiles.set(key, p);
    while (pointTiles.size > 6) pointTiles.delete(pointTiles.keys().next().value!);
  }
  return p;
}

export async function elevationAt(lng: number, lat: number): Promise<number> {
  const t = pixelAt(lng, lat, Z, SIZE);
  const h = await pointTile(t.z, t.x, t.y);
  if (!h) return 0;
  return h.data[t.py * h.width + t.px]!;
}

/**
 * The model's own ground near a point: the terrain averaged over a square one
 * model cell wide (7 × 7 samples; sea and lakes count as sea level). Coarse
 * cells read coarser tiles, so a 15 km cell costs a tile or two.
 */
export async function groundNear(lng: number, lat: number, cellKm: number): Promise<number> {
  const z = cellKm <= 3 ? Z : 10;
  const dLat = cellKm / 111.32;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const samples: Promise<number>[] = [];
  for (let a = 0; a < 7; a++) {
    for (let b = 0; b < 7; b++) {
      const x = lng + ((b + 0.5) / 7 - 0.5) * dLng, y = lat + ((a + 0.5) / 7 - 0.5) * dLat;
      samples.push((async () => {
        const t = pixelAt(x, y, z, SIZE);
        const h = await pointTile(t.z, t.x, t.y);
        if (!h) return 0;
        return Math.max(0, h.data[t.py * h.width + t.px]!);
      })());
    }
  }
  const got = await Promise.all(samples);
  return got.reduce((s, v) => s + v, 0) / got.length;
}

/**
 * Ground height over a box, from terrain tiles at a zoom that gives about one
 * value per screen point (at most zoom 12, at most 5 × 5 tiles: the screen plus a margin). Rows run
 * north to south, in Web Mercator like the tiles. Tiles that fail (no signal,
 * not saved) read as sea level.
 */
export interface Mosaic { merc: [number, number, number, number]; width: number; height: number; data: Float32Array; key: string }

export async function elevationMosaic(bbox: [number, number, number, number], mapZoom: number, reuse?: Mosaic | null): Promise<Mosaic> {
  const [w, s, e, n] = bbox;
  // Zoomed out on the globe (task 8) a coarser zoom keeps it to 5 × 5 tiles; down to zoom 0, the whole Earth in one.
  let z = Math.max(0, Math.min(Z, Math.round(mapZoom)));
  const tileRange = (zz: number) => {
    const a = pixelAt(w, n, zz, SIZE);
    const b = pixelAt(e, s, zz, SIZE);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  };
  let r = tileRange(z);
  while (z > 0 && ((r.x1 - r.x0 + 1) > 5 || (r.y1 - r.y0 + 1) > 5)) r = tileRange(--z);
  const key = `${z}/${r.x0}/${r.y0}/${r.x1}/${r.y1}`;
  if (reuse?.key === key) return reuse;
  // The same box asked again while it is being put together (the fills and the shadows, or two
  // fill updates in a row) shares the one being made: each is up to 26 MB (Performance task 16).
  let p = building.get(key);
  if (!p) {
    p = buildMosaic(z, r, key).finally(() => building.delete(key));
    building.set(key, p);
  }
  return p;
}

const building = new Map<string, Promise<Mosaic>>();

async function buildMosaic(z: number, r: { x0: number; y0: number; x1: number; y1: number }, key: string): Promise<Mosaic> {
  const nx = r.x1 - r.x0 + 1;
  const ny = r.y1 - r.y0 + 1;
  const width = nx * SIZE;
  const height = ny * SIZE;
  const data = new Float32Array(width * height);
  const jobs: Promise<void>[] = [];
  for (let ty = r.y0; ty <= r.y1; ty++) {
    for (let tx = r.x0; tx <= r.x1; tx++) {
      jobs.push(tileHeights(z, tx, ty).then((h) => {
        if (!h) return;
        const t0 = stopwatch.start();
        const ox = (tx - r.x0) * SIZE;
        const oy = (ty - r.y0) * SIZE;
        for (let y = 0; y < SIZE; y++) data.set(h.data.subarray(y * h.width, y * h.width + SIZE), (oy + y) * width + ox);
        stopwatch.stop('Terrain heights: piece together', t0);
      }).catch(() => undefined));
    }
  }
  await Promise.all(jobs);
  const N = 2 ** z;
  return { merc: [r.x0 / N, r.y0 / N, (r.x1 + 1) / N, (r.y1 + 1) / N], width, height, data, key };
}

/**
 * Heights along a line from single tiles closer than zoom 12, for where a
 * detailed survey exists: only the tiles asked for, never a box of them, as a
 * long route's box would hold hundreds of megabytes. Null outside them.
 */
export async function closeHeights(z: number, tiles: readonly { x: number; y: number }[]): Promise<(lng: number, lat: number) => number | null> {
  const got = new Map<string, Heights>();
  // A few at a time: each is about 1 MB once unpacked.
  const queue = [...tiles];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const h = await tileHeights(z, t.x, t.y);
      if (h) got.set(`${t.x}/${t.y}`, h);
    }
  }));
  const n = SIZE * 2 ** z;
  const at = (x: number, y: number) => {
    const h = got.get(`${Math.floor(x / SIZE)}/${Math.floor(y / SIZE)}`);
    return h ? h.data[(y % SIZE) * h.width + (x % SIZE)]! : null;
  };
  return (lng, lat) => {
    const x = mercX(lng) * n - 0.5, y = mercY(lat) * n - 0.5;
    const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy;
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    if (a === null || b === null || c === null || d === null) return a ?? b ?? c ?? d;
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}

/** How far round a place its ground is looked at for mountains (km), and the zoom it is read at: a height about every 200 m, one to four pieces. */
const AROUND_KM = 25, AROUND_Z = 9;
let around: { key: string; range: GroundRange | null } | null = null;
/** The lowest and highest ground around a place, when it has been read. */
export const groundAround = (lng: number, lat: number): GroundRange | null => (around?.key === placeKey(lng, lat) ? around.range : null);
const placeKey = (lng: number, lat: number) => `${lng.toFixed(4)},${lat.toFixed(4)}`;

/** Reads the ground around a place once; `done` when it is in. A piece that does not come leaves it unknown, never flat. */
export async function readGroundAround(lng: number, lat: number, done: () => void): Promise<void> {
  const key = placeKey(lng, lat);
  if (around?.key === key) return;
  const mine = (around = { key, range: null as GroundRange | null }), dLat = AROUND_KM / 111.32, dLng = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const a = pixelAt(lng - dLng, lat + dLat, AROUND_Z, SIZE), b = pixelAt(lng + dLng, lat - dLat, AROUND_Z, SIZE), jobs: Promise<[number, number]>[] = [];
  for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) jobs.push(tileHeights(AROUND_Z, x, y).then((h) => {
    if (!h) return [0, 0];
    let low = Infinity, high = 0;
    const x0 = x === a.x ? a.px : 0, x1 = x === b.x ? b.px : SIZE - 1, y0 = y === a.y ? a.py : 0, y1 = y === b.y ? b.py : SIZE - 1;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const z = Math.max(0, h.data[j * h.width + i]!); if (z < low) low = z; if (z > high) high = z; }
    return [low, high];
  }));
  try {
    const got = await Promise.all(jobs);
    mine.range = { low: Math.min(...got.map((g) => g[0])), high: Math.max(...got.map((g) => g[1])) };
    if (around === mine) done();
  } catch { if (around === mine) around = null; }
}
