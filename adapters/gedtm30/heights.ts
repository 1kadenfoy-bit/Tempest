// Adapter: GEDTM30, a worldwide model of the bare ground with the trees and
// buildings taken out (OpenGeoHub, version 1.2, 30 m).
//
// Checked Dec 23, 2026:
// - One 432 GB GeoTIFF (BigTIFF, little-endian) read by byte range; answers any page.
// - 2048 × 2048 pixel blocks of 32-bit floats, metres, deflate, with each
//   pixel stored as its difference from the one to its left (predictor 2).
//   A land block is about 7 MB and covers 0.57°: some 63 km north to south and
//   40 km across in BC. There are no smaller pieces at full detail.
// - The block tables are in the middle of the file, so only the 8 bytes needed are read.
// - Licence CC BY 4.0.
// - Closer to laser scans than the satellite model in forest, not on open
//   ground (core/routes/ground.ts has the test).
import { WORLD } from '../../core/sources/area';

export const source = {
  id: 'gedtm30',
  name: 'GEDTM30 tree-free ground model',
  provides: 'Ground height without the trees, for routes where the terrain comes from a satellite',
  baseUrl: 'https://s3.opengeohub.org/global/dtm/v1.2/gedtm_rf_m_30m_s_20060101_20151231_go_epsg.4326.3855_v1.2.tif',
  licence: 'CC BY 4.0',
  attribution: '© OpenGeoHub, GEDTM30 (CC BY 4.0)',
  link: 'https://codeberg.org/openlandmap/GEDTM30',
  terms: 'Free to use with credit; read a piece at a time, and pieces read are kept on the phone',
  kind: 'terrain',
  variables: ['ground height'],
  area: WORLD,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: false,
} as const;

const PATIENCE_MS = 45_000;

export interface Layout {
  width: number;
  height: number;
  block: number;
  /** Where the tables of block places and sizes begin. */
  offsets: number;
  counts: number;
  /** Degrees a pixel, and the top left corner. */
  res: [number, number];
  origin: [number, number];
}

type Read = (from: number, length: number) => Promise<ArrayBuffer>;

const readRange: Read = async (from, length) => {
  const res = await fetch(source.baseUrl, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: AbortSignal.timeout(PATIENCE_MS) });
  // A server that ignores the range would send all 432 GB: only a partial answer is read.
  if (res.status !== 206) { void res.body?.cancel(); throw new Error(`tree-free ground ${res.status}`); }
  const got = await res.arrayBuffer();
  if (got.byteLength !== length) throw new Error('tree-free ground: a short answer');
  return got;
};

const int = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

/** The file's layout, from its first bytes and the first image's tags. */
export async function readLayout(read: Read): Promise<Layout> {
  const head = new DataView(await read(0, 16));
  if (head.getUint16(0, true) !== 0x4949 || head.getUint16(2, true) !== 43) throw new Error('tree-free ground: not the file expected');
  const at = int(head, 8);
  const count = int(new DataView(await read(at, 8)), 0);
  if (count > 100) throw new Error('tree-free ground: not the file expected');
  const tags = new DataView(await read(at + 8, count * 20));
  const value = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const p = i * 20, type = tags.getUint16(p + 2, true);
    const single = int(tags, p + 4) === 1;
    value.set(tags.getUint16(p, true), single && type === 3 ? tags.getUint16(p + 12, true) : single && type === 4 ? tags.getUint32(p + 12, true) : int(tags, p + 12));
  }
  const tag = (id: number) => { const v = value.get(id); if (v === undefined) throw new Error(`tree-free ground: no tag ${id}`); return v; };
  // 32-bit floats, deflate, differences from the left, square blocks: anything else would be read wrongly.
  if (tag(258) !== 32 || tag(259) !== 8 || tag(317) !== 2 || tag(339) !== 3 || tag(322) !== tag(323)) throw new Error('tree-free ground: packed another way');
  const scale = new DataView(await read(tag(33550), 16)), tie = new DataView(await read(tag(33922), 48));
  return {
    width: tag(256), height: tag(257), block: tag(322), offsets: tag(324), counts: tag(325),
    res: [scale.getFloat64(0, true), scale.getFloat64(8, true)], origin: [tie.getFloat64(24, true), tie.getFloat64(32, true)],
  };
}

/** Rows and columns of a block, last ones included. */
export interface Part { r0: number; r1: number; c0: number; c1: number }

/** Part of a packed block: unpacked row by row, keeping only what is asked for, and stopped after its last row. */
export async function unpack(packed: BlobPart, block: number, part: Part): Promise<Float32Array> {
  const cols = part.c1 - part.c0 + 1;
  const out = new Float32Array(cols * (part.r1 - part.r0 + 1));
  const row = new Uint8Array(block * 4), whole = new Int32Array(row.buffer), asFloat = new Float32Array(row.buffer);
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let r = 0, have = 0;
  while (r <= part.r1) {
    const { done, value } = await reader.read();
    if (done) throw new Error('tree-free ground: a block ended early');
    for (let at = 0; at < value.length && r <= part.r1;) {
      const n = Math.min(row.length - have, value.length - at);
      row.set(value.subarray(at, at + n), have);
      at += n;
      have += n;
      if (have < row.length) break;
      have = 0;
      if (r >= part.r0) {
        for (let c = 1; c <= part.c1; c++) whole[c] = whole[c]! + whole[c - 1]!;
        out.set(asFloat.subarray(part.c0, part.c1 + 1), (r - part.r0) * cols);
      }
      r++;
    }
  }
  void reader.cancel().catch(() => undefined);
  return out;
}

/** Downloaded blocks stay on the phone: a second hike in the same area downloads nothing. */
const CACHE = 'tempest-tree-free-v1';
const MOST_BLOCKS = 4;
const keyOf = (i: number) => new Request(`${source.baseUrl}?block=${i}`);

const coming = new Map<number, Promise<ArrayBuffer | null>>();
/** One download for hikes in the same block opened close together. */
function blockBytes(l: Layout, i: number): Promise<ArrayBuffer | null> {
  let p = coming.get(i);
  if (!p) {
    p = readBlock(l, i).finally(() => coming.delete(i));
    coming.set(i, p);
  }
  return p;
}

async function readBlock(l: Layout, i: number): Promise<ArrayBuffer | null> {
  const cache = await caches.open(CACHE).catch(() => null);
  const kept = await cache?.match(keyOf(i)).catch(() => undefined);
  if (kept) return kept.arrayBuffer();
  const [where, size] = await Promise.all([readRange(l.offsets + 8 * i, 8), readRange(l.counts + 4 * i, 4)]);
  const length = new DataView(size).getUint32(0, true);
  // An empty block: the open sea.
  if (!length) return null;
  if (length > 40_000_000) throw new Error('tree-free ground: a block too large');
  const bytes = await readRange(int(new DataView(where), 0), length);
  if (cache) {
    await cache.put(keyOf(i), new Response(bytes.slice(0))).catch(() => undefined);
    const keys = await cache.keys().catch(() => []);
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST_BLOCKS)).map((k) => cache.delete(k)));
  }
  return bytes;
}

let layout: Promise<Layout> | null = null;
/** A route over more blocks than this is left as the satellite reads it: each is 7 MB. */
const MOST_AT_ONCE = 3;

/**
 * The bare ground's height at each point, metres above sea level, read between
 * pixels; null where the model has nothing or the route spans too much of it.
 */
export async function treeFreeHeights(points: readonly { lng: number; lat: number }[]): Promise<(number | null)[]> {
  layout ??= readLayout(readRange);
  layout.catch(() => { layout = null; });
  const l = await layout;
  const place = points.map((p) => {
    const x = (p.lng - l.origin[0]) / l.res[0] - 0.5, y = (l.origin[1] - p.lat) / l.res[1] - 0.5;
    const c = Math.floor(x), r = Math.floor(y);
    return { bx: Math.floor(c / l.block), by: Math.floor(r / l.block), c: c % l.block, r: r % l.block, u: x - c, v: y - r, ok: c >= 0 && r >= 0 && c < l.width && r < l.height };
  });
  const out: (number | null)[] = points.map(() => null);
  const across = Math.ceil(l.width / l.block);
  const blocks = new Map<number, number[]>();
  place.forEach((p, i) => { if (p.ok) { const b = p.by * across + p.bx; const have = blocks.get(b); if (have) have.push(i); else blocks.set(b, [i]); } });
  if (blocks.size > MOST_AT_ONCE) return out;
  for (const [b, ids] of blocks) {
    const bytes = await blockBytes(l, b);
    if (!bytes) continue;
    // The four pixels round each point; at a block's far edge its own last pixel stands in for the next block's.
    const last = l.block - 1;
    let r0 = last, r1 = 0, c0 = last, c1 = 0;
    for (const i of ids) { const p = place[i]!; r0 = Math.min(r0, p.r); r1 = Math.max(r1, Math.min(last, p.r + 1)); c0 = Math.min(c0, p.c); c1 = Math.max(c1, Math.min(last, p.c + 1)); }
    const data = await unpack(bytes, l.block, { r0, r1, c0, c1 });
    const cols = c1 - c0 + 1;
    for (const i of ids) {
      const p = place[i]!;
      const at = (r: number, c: number) => data[(Math.min(r1, r) - r0) * cols + Math.min(c1, c) - c0]!;
      const h = (at(p.r, p.c) * (1 - p.u) + at(p.r, p.c + 1) * p.u) * (1 - p.v) + (at(p.r + 1, p.c) * (1 - p.u) + at(p.r + 1, p.c + 1) * p.u) * p.v;
      // The model's "nothing here" is a huge negative number.
      if (Number.isFinite(h) && h > -1000 && h < 9000) out[i] = h;
    }
  }
  return out;
}
