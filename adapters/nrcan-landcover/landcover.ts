// Adapter: the 2020 Land Cover of Canada (Natural Resources Canada, from
// Landsat pictures): what covers the ground, one class for each 30 m.
//
// Checked Dec 24, 2026:
// - One GeoTIFF (BigTIFF, little-endian, cloud-optimised) read by byte range;
//   the bucket answers any page.
// - 190,001 × 160,001 pixels of one byte, LZW, blocks of 512 × 512, with
//   halved copies (60 m, 120 m, ...) behind it. The tags of all of them fit in
//   the first 20 KB; a block is 1 to 150 KB.
// - Canada Atlas Lambert (EPSG:3979): 49° and 77° parallels, middle at 49° N,
//   95° W, on the GRS80 ellipsoid.
// - Classes as in its ClassIndex_v2.pdf; 0 is outside Canada.
// - Open Government Licence – Canada.
import { CANADA } from '../../core/sources/areas';

export const source = {
  id: 'nrcan-landcover',
  name: '2020 Land Cover of Canada',
  provides: 'What covers the ground (forest, grass, crops, wetland, tundra, rock), for the 3D landscapes',
  baseUrl: 'https://datacube-prod-data-public.s3.ca-central-1.amazonaws.com/store/land/landcover/landcover-2020-classification.tif',
  licence: 'Open Government Licence – Canada',
  attribution: 'Contains information licensed under the Open Government Licence – Canada (2020 Land Cover of Canada, Natural Resources Canada)',
  link: 'https://open.canada.ca/data/en/dataset/ee1580ab-a23d-4f86-a09b-79763677eb47',
  terms: 'Free to use with credit; read a small piece at a time',
  kind: 'terrain-zones',
  variables: ['land cover'],
  area: CANADA,
  time: { kind: 'fixed' },
  gridKm: 0.03,
  offline: false,
} as const;

const PATIENCE_MS = 30_000;
const HEAD_BYTES = 20_480;

/** One of the file's pictures: the whole one, or a halved copy. */
export interface Level { width: number; height: number; offsets: number; counts: number; across: number }
export interface Layout { block: number; res: number; origin: [number, number]; levels: Level[] }

const int = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

/** The file's pictures, from its first bytes. */
export function readLayout(head: ArrayBuffer): Layout {
  const v = new DataView(head);
  if (v.getUint16(0, true) !== 0x4949 || v.getUint16(2, true) !== 43) throw new Error('land cover: not the file expected');
  const levels: Level[] = [];
  let res = 0, origin: [number, number] = [0, 0], block = 0;
  for (let at = int(v, 8); at > 0 && at + 8 <= head.byteLength;) {
    const count = int(v, at);
    if (count > 100 || at + 16 + count * 20 > head.byteLength) break;
    const tags = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const p = at + 8 + i * 20, type = v.getUint16(p + 2, true), one = int(v, p + 4) === 1;
      tags.set(v.getUint16(p, true), one && type === 3 ? v.getUint16(p + 12, true) : one && type === 4 ? v.getUint32(p + 12, true) : int(v, p + 12));
    }
    const tag = (id: number) => { const t = tags.get(id); if (t === undefined) throw new Error(`land cover: no tag ${id}`); return t; };
    // One byte a pixel, LZW, no differences, square blocks: anything else would be read wrongly.
    if (tag(258) !== 8 || tag(259) !== 5 || (tags.get(317) ?? 1) !== 1 || tag(322) !== tag(323)) throw new Error('land cover: packed another way');
    if (!levels.length) {
      block = tag(322);
      res = v.getFloat64(tag(33550), true);
      origin = [v.getFloat64(tag(33922) + 24, true), v.getFloat64(tag(33922) + 32, true)];
    }
    const width = tag(256), across = Math.ceil(width / block);
    // The smallest copies fit one block, whose place stands where a table's would: not needed here.
    if (across > 1) levels.push({ width, height: tag(257), offsets: tag(324), counts: tag(325), across });
    at = int(v, at + 8 + count * 20);
  }
  if (!levels.length) throw new Error('land cover: no picture in the file');
  return { block, res, origin, levels };
}

/** Unpacks a block of TIFF LZW: codes of 9 to 12 bits, the first bit highest. */
export function unpackLzw(packed: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length), CLEAR = 256, END = 257;
  // Each code is a string already written: where it begins in `out`, and how long it is.
  const from = new Uint32Array(4097), size = new Uint16Array(4097);
  let at = 0, bits = 0, have = 0, width = 9, next = 258, last = -1, lastAt = 0, lastSize = 0;
  for (let i = 0; at < length;) {
    while (have < width) {
      if (i >= packed.length) throw new Error('land cover: a block ended early');
      bits = ((bits << 8) | packed[i++]!) >>> 0;
      have += 8;
    }
    const code = (bits >>> (have - width)) & ((1 << width) - 1);
    have -= width;
    bits &= (1 << have) - 1;
    if (code === CLEAR) { width = 9; next = 258; last = -1; continue; }
    if (code === END) break;
    const start = at;
    if (code < 256) out[at++] = code;
    else {
      const known = code < next;
      if (!known && (code !== next || last < 0)) throw new Error('land cover: a block that makes no sense');
      // The one string not known yet is the last one with its own first byte behind it.
      const f = known ? from[code]! : lastAt, n = known ? size[code]! : lastSize + 1;
      for (let k = 0; k < n && at < length; k++) out[at++] = out[f + k]!;
    }
    if (last >= 0 && next < 4096) { from[next] = lastAt; size[next] = lastSize + 1; next++; }
    last = code;
    lastAt = start;
    lastSize = at - start;
    if (next >= (1 << width) - 1 && width < 12) width++;
  }
  if (at < length) throw new Error('land cover: a block ended early');
  return out;
}

const RAD = Math.PI / 180, A = 6378137, E = Math.sqrt(0.00669438002290);
const narrow = (lat: number) => Math.cos(lat) / Math.sqrt(1 - (E * Math.sin(lat)) ** 2);
const squash = (lat: number) => Math.tan(Math.PI / 4 - lat / 2) / ((1 - E * Math.sin(lat)) / (1 + E * Math.sin(lat))) ** (E / 2);
const N = Math.log(narrow(49 * RAD) / narrow(77 * RAD)) / Math.log(squash(49 * RAD) / squash(77 * RAD));
const F = narrow(49 * RAD) / (N * squash(49 * RAD) ** N), R0 = A * F * squash(49 * RAD) ** N;

/** Metres east and north on the file's map (Canada Atlas Lambert). */
export function toAtlas(lon: number, lat: number): [number, number] {
  const r = A * F * squash(lat * RAD) ** N, turn = N * (lon + 95) * RAD;
  return [r * Math.sin(turn), R0 - r * Math.cos(turn)];
}

// ---- reading

async function readRange(from: number, length: number): Promise<ArrayBuffer> {
  const res = await fetch(source.baseUrl, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: AbortSignal.timeout(PATIENCE_MS) });
  // A server that ignores the range would send the whole file: only a partial answer is read.
  if (res.status !== 206) { void res.body?.cancel(); throw new Error(`land cover ${res.status}`); }
  const got = await res.arrayBuffer();
  if (got.byteLength !== length) throw new Error('land cover: a short answer');
  return got;
}

/** Keeps what was read last, and lets go of a failed read, so it is asked again. */
class Kept<T> {
  private had = new Map<string, Promise<T>>();
  constructor(private readonly most: number) {}
  get(key: string, read: () => Promise<T>): Promise<T> {
    const p = this.had.get(key) ?? read();
    this.had.delete(key);
    this.had.set(key, p);
    p.catch(() => { if (this.had.get(key) === p) this.had.delete(key); });
    if (this.had.size > this.most) this.had.delete(this.had.keys().next().value!);
    return p;
  }
}

/** Unpacked blocks are 256 KB each, and a block is 15 km of ground at 30 m. */
const blocks = new Kept<Uint8Array | null>(24);
/** The tables of places and sizes, a run of entries at a time. */
const RUN = 256;
const tables = new Kept<DataView>(40);
const layouts = new Kept<Layout>(1);
const layoutNow = () => layouts.get('', async () => readLayout(await readRange(0, HEAD_BYTES)));

const entries = (l: Level, table: number, bytes: number, i: number) => {
  const run = Math.floor(i / RUN), total = l.across * Math.ceil(l.height / 512);
  return tables.get(`${table}/${run}`, async () => new DataView(await readRange(table + run * RUN * bytes, Math.min(RUN, total - run * RUN) * bytes)));
};

/** Downloaded blocks stay on the phone, as they came: about 60 KB each. */
const CACHE = 'tempest-land-cover-v1', MOST_STORED = 160;
const keyOf = (level: number, i: number) => new Request(`${source.baseUrl}?copy=${level}&block=${i}`);

async function readBlock(l: Layout, level: number, i: number): Promise<Uint8Array | null> {
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE).catch(() => null);
  const kept = await cache?.match(keyOf(level, i)).catch(() => undefined);
  let bytes = kept ? await kept.arrayBuffer() : null;
  if (!bytes) {
    const at = l.levels[level]!, k = i % RUN;
    const [where, size] = await Promise.all([entries(at, at.offsets, 8, i), entries(at, at.counts, 4, i)]);
    const length = size.getUint32(k * 4, true);
    if (!length) return null;
    if (length > 1_000_000) throw new Error('land cover: a block too large');
    bytes = await readRange(int(where, k * 8), length);
    if (cache) {
      await cache.put(keyOf(level, i), new Response(bytes.slice(0))).catch(() => undefined);
      const keys = await cache.keys().catch(() => []);
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST_STORED)).map((r) => cache.delete(r)));
    }
  }
  return unpackLzw(new Uint8Array(bytes), l.block * l.block);
}

/**
 * The class at each of `places` (longitude and latitude, one after another), read from the copy whose pixels are no
 * wider than `metres`. 0 outside Canada.
 */
export async function landCoverAt(places: Float64Array, metres: number): Promise<Uint8Array> {
  const l = await layoutNow();
  const level = Math.max(0, Math.min(l.levels.length - 1, Math.floor(Math.log2(metres / l.res + 1e-6)))), at = l.levels[level]!, res = l.res * 2 ** level;
  const n = places.length / 2, out = new Uint8Array(n), pixel = new Int32Array(n * 2), wanted = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const [e, north] = toAtlas(places[i * 2]!, places[i * 2 + 1]!);
    const c = Math.floor((e - l.origin[0]) / res), r = Math.floor((l.origin[1] - north) / res);
    const inside = c >= 0 && r >= 0 && c < at.width && r < at.height;
    pixel[i * 2] = inside ? c : -1;
    pixel[i * 2 + 1] = r;
    if (inside) wanted.set(Math.floor(r / l.block) * at.across + Math.floor(c / l.block), 0);
  }
  const got = new Map(await Promise.all([...wanted.keys()].map(async (i) => [i, await blocks.get(`${level}/${i}`, () => readBlock(l, level, i))] as const)));
  for (let i = 0; i < n; i++) {
    const c = pixel[i * 2]!, r = pixel[i * 2 + 1]!;
    if (c < 0) continue;
    const b = got.get(Math.floor(r / l.block) * at.across + Math.floor(c / l.block));
    if (b) out[i] = b[(r % l.block) * l.block + (c % l.block)]!;
  }
  return out;
}
