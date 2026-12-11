// Ground elevation at a point, read from the same Mapterhorn terrain tiles the
// hillshade uses (zoom 12, about 12 m per pixel here).
import { pixelAt, terrariumElevation } from '../../core/geo/terrain';
import { terrainSource } from './terrain';
import { stopwatch } from '../../core/perf/stopwatch';

const Z = 12;
const SIZE = 512;
// A view needs up to 16 tiles; keep a few views' worth.
const cache = new Map<string, Promise<ImageData | null>>();

/**
 * One terrain tile's pixels; null where Mapterhorn has no tile: the open sea
 * (it answers 404 there, checked Dec 5 off California and in the open
 * Pacific), read as sea level. Lakes and the coast have tiles, with the water's
 * own surface height. Before Dec 5 a pin on the open sea waited for a height
 * for good (Kaden: "the pin should just use the elevation of that body of water").
 */
async function tilePixels(z: number, x: number, y: number): Promise<ImageData | null> {
  const key = `${z}/${x}/${y}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      // Past the 180° line the tiles go round again (a mosaic keeps the screen's own columns).
      const n = 2 ** z;
      const url = terrainSource.url.replace('{z}', String(z)).replace('{x}', String(((x % n) + n) % n)).replace('{y}', String(y));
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
      const pixels = ctx.getImageData(0, 0, bmp.width, bmp.height);
      // Let go of the decoded picture and the canvas now (Performance task 16): Safari's clean-up does not
      // see their size, so without this each held about 1 MB until it happened to run.
      bmp.close();
      canvas.width = canvas.height = 0;
      stopwatch.stop('Terrain heights: unpack a picture', t0);
      return pixels;
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
  }
  return p;
}

export async function elevationAt(lng: number, lat: number): Promise<number> {
  const t = pixelAt(lng, lat, Z, SIZE);
  const img = await tilePixels(t.z, t.x, t.y);
  if (!img) return 0;
  const i = (t.py * img.width + t.px) * 4;
  return terrariumElevation(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!);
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
        const img = await tilePixels(t.z, t.x, t.y);
        if (!img) return 0;
        const i = (t.py * img.width + t.px) * 4;
        return Math.max(0, terrariumElevation(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!));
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
      jobs.push(tilePixels(z, tx, ty).then((img) => {
        if (!img) return;
        const t0 = stopwatch.start();
        const ox = (tx - r.x0) * SIZE;
        const oy = (ty - r.y0) * SIZE;
        const d = img.data;
        for (let y = 0; y < SIZE; y++) {
          const row = (oy + y) * width + ox;
          for (let x = 0; x < SIZE; x++) {
            const i = (y * img.width + x) * 4;
            data[row + x] = terrariumElevation(d[i]!, d[i + 1]!, d[i + 2]!);
          }
        }
        stopwatch.stop('Terrain heights: piece together', t0);
      }).catch(() => undefined));
    }
  }
  await Promise.all(jobs);
  const N = 2 ** z;
  return { merc: [r.x0 / N, r.y0 / N, (r.x1 + 1) / N, (r.y1 + 1) / N], width, height, data, key };
}
