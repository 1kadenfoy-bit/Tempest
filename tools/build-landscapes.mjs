#!/usr/bin/env node
// Which of the landscapes each part of Canada and the United States belongs to, as a small grid
// (public/landscape/regions.bin, read by core/landscape/regions.ts), from the
// RESOLVE Ecoregions 2017 (CC BY 4.0, https://ecoregions.appspot.com).
//
//   curl -O https://storage.googleapis.com/teow2016/Ecoregions2017.zip   (150 MB; unzip it into an empty folder)
//   node tools/build-landscapes.mjs <that folder>
//
// Each ecoregion's outline is drawn on the grid, the largest first, so the
// small ones inside others stay. Cells just off a coast take the land beside
// them, since the outlines are simpler than the shore.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/build-landscapes.mjs <folder with Ecoregions2017.shp and .dbf>'); process.exit(1); }

/** The landscapes in the order of core/landscape/regions.ts, and their ecoregions (ECO_ID). */
const LANDSCAPES = [
  [349, 351, 359, 360, 364, 365, 403, 420], // coastal rainforest, with the redwoods
  [346, 348, 354, 356, 362, 398, 429, 430, 434, 438], // dry interior: pine, sage and bunchgrass
  [345, 350, 352, 353, 355, 357, 358, 361, 366, 367, 368, 380, 405], // mountains
  [369, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 381, 382, 383], // northern spruce
  [328, 329, 331, 333, 334, 335, 336, 338, 339, 340, 342, 343, 344, 347], // leafy forest
  [386, 387, 388, 389, 390, 391, 392, 394, 395, 396, 397, 401, 402], // prairie
  [404, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 418, 419, 421], // Arctic tundra
  [326, 428, 433, 435, 436, 437], // desert
  [385, 422, 423, 424, 425], // chaparral and oak savanna
  [330, 332, 337, 341, 363, 384, 393, 399, 400, 581, 612], // the warm south: pine, oak, cypress and palmetto
  [623, 636, 639, 640, 641], // Hawaii
];
const WEST = -180, SOUTH = 18, EAST = -52, NORTH = 84;
/** Drawn twice as fine as it is kept. */
const PER_DEGREE = 10, FINE = 20, SHORE = 12;
const nx = (EAST - WEST) * FINE, ny = (NORTH - SOUTH) * FINE;

// The table: which ecoregion each outline is.
const dbf = readFileSync(`${dir}/Ecoregions2017.dbf`);
const rows = dbf.readUInt32LE(4), headLength = dbf.readUInt16LE(8), rowLength = dbf.readUInt16LE(10);
const field = (name) => { for (let p = 32, at = 1; dbf[p] !== 13; at += dbf[p + 16], p += 32) if (dbf.toString('latin1', p, p + 11).replace(/\0.*/s, '') === name) return [at, dbf[p + 16]]; throw new Error(`no field ${name}`); };
const read = ([at, n], i) => dbf.toString('latin1', headLength + i * rowLength + at, headLength + i * rowLength + at + n).trim();
const ID = field('ECO_ID'), REALM = field('REALM');

// The outlines, the outer rings only: what lies in a hole is another ecoregion, drawn after.
const shp = readFileSync(`${dir}/Ecoregions2017.shp`), rings = [];
for (let p = 100, i = 0; i < rows; i++) {
  const length = shp.readInt32BE(p + 4) * 2, at = p + 8;
  p = at + length;
  const landscape = LANDSCAPES.findIndex((l) => l.includes(Math.round(Number(read(ID, i))))) + 1;
  if (!landscape || !['Nearctic', 'Neotropic', 'Oceania'].includes(read(REALM, i)) || shp.readInt32LE(at) !== 5) continue;
  const parts = shp.readInt32LE(at + 36), points = shp.readInt32LE(at + 40), first = at + 44 + parts * 4;
  for (let k = 0; k < parts; k++) {
    const a = shp.readInt32LE(at + 44 + k * 4), b = k + 1 < parts ? shp.readInt32LE(at + 48 + k * 4) : points, ring = [];
    for (let q = a; q < b; q++) ring.push([(shp.readDoubleLE(first + q * 16) - WEST) * FINE, (NORTH - shp.readDoubleLE(first + q * 16 + 8)) * FINE]);
    const area = ring.reduce((s, [x, y], q) => { const [u, v] = ring[(q + 1) % ring.length]; return s + x * v - u * y; }, 0) / 2;
    if (area > 0) rings.push({ landscape, ring, area });
  }
}
rings.sort((a, b) => b.area - a.area);

let grid = new Uint8Array(nx * ny);
for (const { landscape, ring } of rings) {
  const ys = ring.map((q) => q[1]), top = Math.max(0, Math.floor(ys.reduce((a, b) => Math.min(a, b), Infinity))), bottom = Math.min(ny - 1, Math.ceil(ys.reduce((a, b) => Math.max(a, b), -Infinity)));
  const crossings = Array.from({ length: Math.max(0, bottom - top + 1) }, () => []);
  ring.forEach(([x0, y0], q) => {
    const [x1, y1] = ring[(q + 1) % ring.length], low = Math.min(y0, y1), high = Math.max(y0, y1);
    for (let j = Math.max(top, Math.ceil(low - 0.5)); j <= bottom && j + 0.5 < high; j++) crossings[j - top].push(x0 + ((j + 0.5 - y0) / (y1 - y0)) * (x1 - x0));
  });
  crossings.forEach((xs, j) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil(xs[k] - 0.5)); i < nx && i + 0.5 < xs[k + 1]; i++) grid[(top + j) * nx + i] = landscape;
  });
}
for (let round = 0; round < SHORE; round++) {
  const next = grid.slice();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const at = j * nx + i;
    if (!grid[at]) next[at] = (i && grid[at - 1]) || (i < nx - 1 && grid[at + 1]) || (j && grid[at - nx]) || (j < ny - 1 && grid[at + nx]) || 0;
  }
  grid = next;
}

const skip = FINE / PER_DEGREE, w = nx / skip, h = ny / skip;
const kept = Uint8Array.from({ length: w * h }, (_, k) => grid[Math.floor(k / w) * skip * nx + (k % w) * skip]);
const out = Buffer.alloc(12), runs = [];
[WEST, NORTH].forEach((v, i) => out.writeInt16LE(v, i * 2));
// A landscape's number takes four bits.
[PER_DEGREE, w, h, 4].forEach((v, i) => out.writeUInt16LE(v, 4 + i * 2));
for (let i = 0; i < kept.length;) {
  let n = 1;
  while (i + n < kept.length && kept[i + n] === kept[i] && n < 65535) n++;
  runs.push(...(n < 15 ? [kept[i] | (n << 4)] : [kept[i] | (15 << 4), n & 255, n >> 8]));
  i += n;
}
mkdirSync('public/landscape', { recursive: true });
writeFileSync('public/landscape/regions.bin', Buffer.concat([out, Buffer.from(runs)]));
console.log(`${w} × ${h} cells, ${out.length + runs.length} bytes;`, kept.reduce((c, v) => { c[v]++; return c; }, Array(LANDSCAPES.length + 1).fill(0)).join(' '));
