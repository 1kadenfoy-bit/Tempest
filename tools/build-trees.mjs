#!/usr/bin/env node
// Builds public/trees/: where each tree stands and how tall it is, for the 3D
// trees (app/map/trees-3d.ts). A trial round (Kaden, Dec 24 2026) with one
// mountain, The Black Tusk, and the ground around it.
//
// The trees are read from a map of tree heights, one number for every 0.8 m of
// ground here, worked out by Meta and the World Resources Institute from
// satellite pictures. Each tree top is a spot higher than everything around it;
// the taller the tree, the wider the look around, since tall trees stand
// further apart.
//
// Trees standing under or against a taller one are not seen, so a thick forest
// came out thinner than it is (Kaden, Dec 24 2026: "Can we make the forest more
// dense at the valleys?"). Where the survey shows tall forest and no tree top is
// near, a tree is added, a little lower than the forest measured there. These
// stand where there is forest, but their exact places are the app's own.
//
// Source: Meta and World Resources Institute (WRI) 2026, High Resolution Canopy
// Height Maps version 2 (CHMv2), CC BY 4.0. Source imagery © 2016 Vantor.
//
// One file for each zoom 14 map tile with trees, `<x>_<y>.bin`:
//   16 counts (32-bit), one for each zoom 16 square in it, row by row;
//   then the trees, square by square, 3 bytes each: how far east and how far
//   south in the square (0 to 255), and the height in quarter metres.
// Each square's trees are in a shuffled order, so its first half is an even
// half of them: the map draws fewer in the distance.
//
// Run by hand, about a minute:
//   NODE_USE_ENV_PROXY=1 node tools/build-trees.mjs [--box=w,s,e,n]
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
/** The Black Tusk, Garibaldi Lake, the Cheakamus valley and Helm Creek. */
const BOX = (args.box ?? '-123.14,49.885,-122.94,50.025').split(',').map(Number);
const OUT = 'public/trees';
const SOURCE = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm';
const Z = 14, CELLS = 4; // a file's tile, and its squares a side
const FILE_Z = 10, FILE_PX = 32768; // the source's files, and their pixels a side
const TILE_PX = FILE_PX >> (Z - FILE_Z);
const MARGIN = 8; // pixels read around a tile, so its edge trees see their neighbours
const LOWEST = 2; // metres: anything lower is a bush

const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

async function read(url, from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { range: `bytes=${from}-${to}` } });
      if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 3) throw new Error(`${url}: ${err.message}`, { cause: err });
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

/** The first picture's tags in a little-endian TIFF, classic or Big. */
function tags(buf) {
  if (buf.toString('latin1', 0, 2) !== 'II') throw new Error('not a little-endian TIFF');
  const big = buf.readUInt16LE(2) === 43;
  const long = (o) => (big ? Number(buf.readBigUInt64LE(o)) : buf.readUInt32LE(o));
  const dir = long(big ? 8 : 4), count = big ? long(dir) : buf.readUInt16LE(dir);
  const size = big ? 20 : 12, first = dir + (big ? 8 : 2), out = {};
  for (let k = 0; k < count; k++) {
    const e = first + k * size, type = buf.readUInt16LE(e + 2), n = long(e + 4);
    const bytes = { 3: 2, 4: 4, 16: 8 }[type];
    if (!bytes) continue;
    const value = e + (big ? 12 : 8), at = bytes * n <= (big ? 8 : 4) ? value : long(value);
    out[buf.readUInt16LE(e)] = Array.from({ length: n }, (_, j) => (type === 3 ? buf.readUInt16LE(at + j * 2) : type === 4 ? buf.readUInt32LE(at + j * 4) : Number(buf.readBigUInt64LE(at + j * 8))));
  }
  return out;
}

const quadkey = (x, y) => Array.from({ length: FILE_Z }, (_, i) => ((x >> (FILE_Z - 1 - i)) & 1) + 2 * ((y >> (FILE_Z - 1 - i)) & 1)).join('');
const files = new Map();
function openFile(fx, fy) {
  const key = quadkey(fx, fy);
  if (!files.has(key)) files.set(key, (async () => {
    const url = `${SOURCE}/${key}.tif`;
    const t = tags(await read(url, 0, 262143));
    if (t[256][0] !== FILE_PX || t[258][0] !== 8 || t[259][0] !== 8 || (t[317]?.[0] ?? 1) !== 1) throw new Error(`${url}: not the layout this reads`);
    return { url, block: t[322][0], offsets: t[324], lengths: t[325], blocks: new Map() };
  })());
  return files.get(key);
}
/** One block of the source; the same block asked again is the one already read. */
async function block(fx, fy, bx, by) {
  const f = await openFile(fx, fy);
  const i = by * (FILE_PX / f.block) + bx;
  if (!f.blocks.has(i)) f.blocks.set(i, f.lengths[i] ? read(f.url, f.offsets[i], f.offsets[i] + f.lengths[i] - 1).then((b) => inflateSync(b)) : null);
  return f.blocks.get(i);
}

/** Tree heights (m) over a box of the source's pixels, counted from the world's north-west corner. */
async function heights(x0, y0, side) {
  const B = 512, out = new Uint8Array(side * side), jobs = [];
  for (let by = Math.floor(y0 / B); by * B < y0 + side; by++) for (let bx = Math.floor(x0 / B); bx * B < x0 + side; bx++) jobs.push((async () => {
    const per = FILE_PX / B;
    const data = await block(Math.floor(bx / per), Math.floor(by / per), bx % per, by % per);
    if (!data) return;
    for (let y = Math.max(y0, by * B); y < Math.min(y0 + side, (by + 1) * B); y++) for (let x = Math.max(x0, bx * B); x < Math.min(x0 + side, (bx + 1) * B); x++) out[(y - y0) * side + x - x0] = data[(y - by * B) * B + x - bx * B];
  })());
  await Promise.all(jobs);
  return out;
}

/** The mean of each pixel and its eight neighbours: the source is in whole metres, so a crown's top is often flat. */
function smooth(a, side) {
  const out = new Float32Array(a.length);
  for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += a[(y + j) * side + x + i];
    out[y * side + x] = s / 9;
  }
  return out;
}

/** How far a tree of a height looks for a taller one, in pixels: about 1.6 m for a small tree, 3 m for a tall one. */
const reach = (h) => (h < 12 ? 2 : h < 30 ? 3 : 4);

/** The tree tops: [x, y, height] with x and y in pixels from the tile's corner. */
function tops(raw, side) {
  const a = smooth(raw, side), found = [];
  for (let y = MARGIN; y < side - MARGIN; y++) for (let x = MARGIN; x < side - MARGIN; x++) {
    const h = a[y * side + x], tall = raw[y * side + x];
    if (tall < LOWEST) continue;
    const r = reach(tall);
    let top = true;
    for (let j = -r; j <= r && top; j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j > r * r + 1 || (i === 0 && j === 0)) continue;
      const other = a[(y + j) * side + x + i];
      // On a flat top, the first of its pixels is the tree.
      if (other > h || (other === h && (j < 0 || (j === 0 && i < 0)))) { top = false; break; }
    }
    if (top) found.push([x - MARGIN, y - MARGIN, tall]);
  }
  return found;
}

/** Forest at least this tall is filled in: the valleys' forest. The low, open forest near the treeline stays as it was seen. */
const FILL_FROM = 12;
/** The least space between a filled-in tree and any other, in pixels of about 0.8 m. */
const FILL_SPACE = 5.6;

/** Trees for the gaps between the tops in tall forest, as [x, y, height]. */
function between(raw, side, found) {
  const n = side - 2 * MARGIN, box = Math.ceil(FILL_SPACE), across = Math.ceil(n / box), boxes = Array.from({ length: across * across }, () => []);
  const put = (t) => boxes[Math.floor(t[1] / box) * across + Math.floor(t[0] / box)].push(t);
  found.forEach(put);
  const added = [];
  // Many tries at random places: evenly spread with no pattern. Eight to a box leaves few gaps.
  for (let k = across * across * 8; k > 0; k--) {
    const x = Math.floor(random() * n), y = Math.floor(random() * n), h = raw[(y + MARGIN) * side + x + MARGIN];
    if (h < FILL_FROM) continue;
    const bx = Math.floor(x / box), by = Math.floor(y / box);
    let free = true;
    for (let j = Math.max(0, by - 1); j <= Math.min(across - 1, by + 1) && free; j++) for (let i = Math.max(0, bx - 1); i <= Math.min(across - 1, bx + 1); i++) {
      if (boxes[j * across + i].some((t) => (t[0] - x) ** 2 + (t[1] - y) ** 2 < FILL_SPACE ** 2)) { free = false; break; }
    }
    if (!free) continue;
    const tree = [x, y, h * (0.7 + 0.25 * random())];
    put(tree);
    added.push(tree);
  }
  return added;
}

let seed = 7;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const shuffled = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^\d+_\d+\.bin$/.test(f)) rmSync(`${OUT}/${f}`);
const n = 2 ** Z;
const [x0, x1] = [BOX[0], BOX[2]].map((lon) => Math.floor(mercX(lon) * n));
const [y0, y1] = [BOX[3], BOX[1]].map((lat) => Math.floor(mercY(lat) * n));
const names = [];
let total = 0, filled = 0, size = 0;
for (let ty = y0; ty <= y1; ty++) {
  const row = await Promise.all(Array.from({ length: x1 - x0 + 1 }, (_, i) => heights((x0 + i) * TILE_PX - MARGIN, ty * TILE_PX - MARGIN, TILE_PX + 2 * MARGIN)));
  row.forEach((raw, i) => {
    const cell = TILE_PX / CELLS, cells = Array.from({ length: CELLS * CELLS }, () => []);
    const seen = tops(raw, TILE_PX + 2 * MARGIN), extra = between(raw, TILE_PX + 2 * MARGIN, seen);
    filled += extra.length;
    for (const [x, y, h] of [...seen, ...extra]) cells[Math.floor(y / cell) * CELLS + Math.floor(x / cell)].push([x % cell, y % cell, h]);
    const count = cells.reduce((s, c) => s + c.length, 0);
    if (!count) return;
    const out = Buffer.alloc(cells.length * 4 + count * 3);
    let at = cells.length * 4;
    cells.forEach((list, c) => {
      out.writeUInt32LE(list.length, c * 4);
      for (const [x, y, h] of shuffled(list)) {
        out[at++] = Math.min(255, Math.floor(((x + random()) / cell) * 256));
        out[at++] = Math.min(255, Math.floor(((y + random()) / cell) * 256));
        // The source is in whole metres: up to a quarter either way keeps neighbours from standing level.
        out[at++] = Math.min(255, Math.round((h + random() - 0.5) * 4));
      }
    });
    const name = `${x0 + i}_${ty}`;
    writeFileSync(`${OUT}/${name}.bin`, out);
    names.push(name);
    total += count;
    size += out.length;
  });
  console.error(`row ${ty - y0 + 1} of ${y1 - y0 + 1}`);
}
writeFileSync(`${OUT}/index.json`, `${JSON.stringify({ zoom: Z, tiles: names })}\n`);
console.error(`${total} trees (${filled} filled in) in ${names.length} tiles, ${(size / 1e6).toFixed(1)} MB`);
