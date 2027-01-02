#!/usr/bin/env node
// Builds public/avalanche/treeline.json: where the trees actually stop, inside
// Avalanche Canada's forecast areas and the US avalanche centres' zones, so the avalanche layer can paint below
// treeline, treeline and alpine where they are on the ground (Kaden, Dec 21
// 2026: "Build, bands fixed").
//
// Avalanche Canada's bands are about trees, not set heights:
//   below treeline  the forested band;
//   treeline        where the forest thins out into open terrain;
//   alpine          open terrain with few or no trees.
// So for every cell of a grid (0.05° north-south by 0.0625° east-west, about
// 5 by 4.5 km) and every way a slope can face (north, east, south, west, and
// all together), this finds, from the ground nearby (the cell and its eight
// neighbours):
//   forest top  the highest 50 m step of ground that is still mostly forest
//               (half or more of it tree-covered): where treeline begins;
//   tree limit  the first step at or above the forest top with under an eighth trees:
//               the alpine starts there.
// The forest top is found from the top of the mountains down, so avalanche paths,
// cutblocks and meadows low down never count as treeline or alpine; the tree
// limit from the forest top up, so a few shaded summit pixels that read as
// trees do not push the alpine above the peaks. Each needs open ground above it
// (50 m for the forest top, 100 m for the tree limit), so a ski area's runs or a
// bare summit knob do not make an alpine. Where the ground nearby is forested to
// the summits, never reaches the trees' limit, or has no forest at all, the
// height is that of the nearest cells that have one. The bands stay fixed through the winter, as
// Avalanche Canada's do: snow burying the trees is not counted.
//
// Sources:
//   - tree cover: ESA WorldCover 2021 (v200), 10 m, read at 40 m from its
//     overviews; class 10 "tree cover" is forest. CC BY 4.0,
//     © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)
//     processed by ESA WorldCover consortium.
//   - ground heights: the same Mapterhorn tiles the map's hillshade uses, at
//     zoom 10 (about 50 m). Decoded in the Playwright browser, which reads WebP.
//   - forecast areas: api.avalanche.ca/forecasts/en/areas (today's grouping; the
//     areas together always cover the same ground), and the US zones from
//     api.avalanche.org/v2/public/products/map-layer.
//
// Run by hand when the forecast areas change (once a season at most):
//   NODE_USE_ENV_PROXY=1 node tools/build-treeline.mjs [--cache=DIR] [--only=w,s,e,n]
// --cache keeps the downloaded pieces (default .cache/treeline, never
// committed) so a second run is offline; --only builds one box (for checks)
// and writes to --out (default test-results/treeline-box.json). About 1,000
// map pieces and 30 tree-cover files, four at a time.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const CACHE = String(args.cache ?? '.cache/treeline');
const ONLY = args.only ? String(args.only).split(',').map(Number) : null;
const OUT = String(args.out ?? (ONLY ? 'test-results/treeline-box.json' : 'public/avalanche/treeline.json'));
mkdirSync(CACHE, { recursive: true });

// The grid. Cells are counted from 0° north and 180° west so every run lines up.
const DLAT = 0.05, DLON = 0.0625;
const BIN = 50, BINS = 90; // 50 m steps up to 4,500 m (Colorado's treeline is near 3,500 m)
const STEP = 20; // the file's heights, in 20 m steps in one byte (up to 5,080 m)
const ASPECTS = 5; // north, east, south, west, all
const MIN_STEP = 150; // ground samples a 50 m step needs before it counts (about 0.4 km² at 50 m)
const FOREST = 0.5, TREES = 0.12;
const Z = 10, TILE = 512;
const WC_LEVEL = 2; // the overview at 4× the 10 m pixels: 40 m
const WC = (lat, lon) => {
  const ns = lat >= 0 ? `N${String(lat).padStart(2, '0')}` : `S${String(-lat).padStart(2, '0')}`;
  const ew = lon >= 0 ? `E${String(lon).padStart(3, '0')}` : `W${String(-lon).padStart(3, '0')}`;
  return `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${ns}${ew}_Map.tif`;
};
const UA = { 'user-agent': 'Tempest treeline build (personal, non-commercial)' };

async function get(url, file, range) {
  if (file && existsSync(file)) return readFileSync(file);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: range ? { ...UA, range } : UA });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (file) writeFileSync(file, buf);
      return buf;
    } catch (err) {
      if (attempt >= 3) throw new Error(`${url}: ${err.message}`, { cause: err });
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

async function pool(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } }));
}

// ---- Which cells: those touching a forecast area (with one cell to spare) ----
const canada = JSON.parse(await get('https://api.avalanche.ca/forecasts/en/areas', `${CACHE}/areas.json`));
// The US avalanche centres' zones too (Kaden, Dec 21 2026: "the same sort of accuracy with the American side").
const us = JSON.parse(await get('https://api.avalanche.org/v2/public/products/map-layer', `${CACHE}/us-zones.json`));
const bboxOf = (g) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) for (const [x, y] of poly[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};
const areas = { features: [...canada.features, ...us.features].filter((f) => f.geometry).map((f) => ({ ...f, bbox: f.bbox ?? bboxOf(f.geometry) })) };
const cellKey = (r, c) => `${r},${c}`;
const rowOf = (lat) => Math.floor((90 - lat) / DLAT);
const colOf = (lon) => Math.floor((lon + 180) / DLON);
const want = new Set();
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
for (const f of areas.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const [w, s, e, n] = f.bbox;
  for (let r = rowOf(n) - 1; r <= rowOf(s) + 1; r++) for (let c = colOf(w) - 1; c <= colOf(e) + 1; c++) {
    // Inside if any of the cell's 3 × 3 neighbourhood centres is inside the area.
    let hit = false;
    for (let dr = -1; dr <= 1 && !hit; dr++) for (let dc = -1; dc <= 1 && !hit; dc++) {
      const y = 90 - (r + dr + 0.5) * DLAT, x = -180 + (c + dc + 0.5) * DLON;
      hit = polys.some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
    }
    if (hit) want.add(cellKey(r, c));
  }
}
if (ONLY) for (const k of [...want]) {
  const [r, c] = k.split(',').map(Number);
  const y = 90 - (r + 0.5) * DLAT, x = -180 + (c + 0.5) * DLON;
  if (x < ONLY[0] || x > ONLY[2] || y < ONLY[1] || y > ONLY[3]) want.delete(k);
}
console.error(`${want.size} cells in ${areas.features.length} forecast areas`);

// Histograms: per cell, aspect and 50 m step, [forest, other natural ground].
const index = new Map();
for (const k of want) index.set(k, index.size);
const hist = new Uint16Array(index.size * ASPECTS * BINS * 2);
const add = (cell, aspect, bin, tree) => {
  const i = ((cell * ASPECTS + aspect) * BINS + bin) * 2 + (tree ? 0 : 1);
  if (hist[i] < 65535) hist[i]++;
};

// ---- The tree-cover files: WorldCover's 3° tiles, read at 40 m ----
function tiffIfds(buf) {
  const le = buf[0] === 0x49;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const f64 = (o) => (le ? buf.readDoubleLE(o) : buf.readDoubleBE(o));
  const out = [];
  let off = u32(4);
  while (off && off + 2 < buf.length) {
    const n = u16(off), tags = {};
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const size = ({ 3: 2, 4: 4, 12: 8, 16: 8 })[type] ?? 1;
      const at = size * count <= 4 ? e + 8 : u32(e + 8);
      const vals = [];
      for (let j = 0; j < count && j < 4096; j++) vals.push(type === 3 ? u16(at + j * 2) : type === 4 ? u32(at + j * 4) : type === 12 ? f64(at + j * 8) : buf[at + j]);
      tags[tag] = vals;
    }
    out.push(tags);
    off = u32(off + 2 + n * 12);
  }
  return out;
}

async function worldCover(lat0, lon0) {
  const url = WC(lat0, lon0);
  const file = `${CACHE}/wc_${lat0}_${lon0}_l${WC_LEVEL}.bin`;
  if (existsSync(file)) { const b = readFileSync(file); return b.length ? { size: Math.sqrt(b.length), data: b } : null; }
  const head = await get(url, null, 'bytes=0-131071');
  if (!head) { writeFileSync(file, Buffer.alloc(0)); return null; }
  const ifd = tiffIfds(head)[WC_LEVEL];
  if (ifd[259][0] !== 8 || ifd[258][0] !== 8 || (ifd[317]?.[0] ?? 1) !== 1) throw new Error(`${url}: not the deflate, 8-bit layout this reads`);
  const size = ifd[256][0], tw = ifd[322][0], th = ifd[323][0];
  const across = Math.ceil(size / tw), down = Math.ceil(size / th);
  const offs = ifd[324], lens = ifd[325];
  const data = Buffer.alloc(size * size);
  await pool([...offs.keys()], 4, async (t) => {
    if (!lens[t]) return;
    const raw = inflateSync(await get(url, null, `bytes=${offs[t]}-${offs[t] + lens[t] - 1}`));
    const tx = t % across, ty = Math.floor(t / across);
    for (let y = 0; y < th; y++) {
      const row = ty * th + y;
      if (row >= size) break;
      const x0 = tx * tw, w = Math.min(tw, size - x0);
      raw.copy(data, row * size + x0, y * tw, y * tw + w);
    }
  });
  void down;
  writeFileSync(file, data);
  return { size, data };
}

// ---- The ground heights: Mapterhorn at zoom 10, decoded in the browser ----
const browser = await chromium.launch();
const page = await browser.newPage();
async function heights(x, y) {
  const file = `${CACHE}/dem_${Z}_${x}_${y}.f32`;
  if (existsSync(file)) { const b = readFileSync(file); return b.length ? new Float32Array(b.buffer, b.byteOffset, b.length / 4) : null; }
  const webp = await get(`https://tiles.mapterhorn.com/${Z}/${x}/${y}.webp`, null);
  if (!webp) { writeFileSync(file, Buffer.alloc(0)); return null; }
  const out = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await globalThis.createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    const cv = new globalThis.OffscreenCanvas(bmp.width, bmp.height);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    const h = new Float32Array(bmp.width * bmp.height);
    for (let i = 0; i < h.length; i++) h[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    let s = '';
    const u8 = new Uint8Array(h.buffer);
    for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
    return btoa(s);
  }, webp.toString('base64'));
  const buf = Buffer.from(out, 'base64');
  writeFileSync(file, buf);
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
}
const n2 = 2 ** Z;
const tileX = (lon) => Math.floor(((lon + 180) / 360) * n2);
const tileY = (lat) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n2);
const latOfY = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n2))) * 180) / Math.PI;
const lonOfX = (x) => (x / n2) * 360 - 180;

// Group the wanted cells by WorldCover tile, then each tile's map pieces.
const byWc = new Map();
for (const k of want) {
  const [r, c] = k.split(',').map(Number);
  const lat = 90 - (r + 0.5) * DLAT, lon = -180 + (c + 0.5) * DLON;
  const wk = `${Math.floor(lat / 3) * 3},${Math.floor(lon / 3) * 3}`;
  if (!byWc.has(wk)) byWc.set(wk, new Set());
  // Each cell needs its own ground only; neighbours are added up afterwards.
  const s = byWc.get(wk);
  const n = 90 - r * DLAT, so = n - DLAT, w = -180 + c * DLON, e = w + DLON;
  for (let x = tileX(w); x <= tileX(e - 1e-9); x++) for (let y = tileY(n); y <= tileY(so + 1e-9); y++) s.add(`${x},${y}`);
}

let done = 0;
const total = [...byWc.values()].reduce((a, s) => a + s.size, 0);
for (const [wk, tiles] of byWc) {
  const [lat0, lon0] = wk.split(',').map(Number);
  const wc = await worldCover(lat0, lon0);
  if (!wc) { console.error(`no tree cover file for ${wk} (sea)`); done += tiles.size; continue; }
  const px = wc.size / 3; // pixels per degree
  const list = [...tiles].map((t) => t.split(',').map(Number));
  await pool(list, 4, async ([x, y]) => {
    const h = await heights(x, y);
    done++;
    if (done % 50 === 0) console.error(`${done} / ${total} map pieces`);
    if (!h) return;
    const north = latOfY(y), south = latOfY(y + 1), west = lonOfX(x), east = lonOfX(x + 1);
    const dyM = ((north - south) * 111320) / TILE;
    for (let j = 1; j < TILE - 1; j++) {
      const lat = north - ((j + 0.5) / TILE) * (north - south);
      if (lat < lat0 || lat >= lat0 + 3) continue;
      const dxM = (((east - west) * 111320 * Math.cos((lat * Math.PI) / 180)) / TILE);
      const r = rowOf(lat);
      const wy = Math.floor((lat0 + 3 - lat) * px);
      for (let i = 1; i < TILE - 1; i++) {
        const lon = west + ((i + 0.5) / TILE) * (east - west);
        if (lon < lon0 || lon >= lon0 + 3) continue;
        const cell = index.get(cellKey(r, colOf(lon)));
        if (cell === undefined) continue;
        const cls = wc.data[wy * wc.size + Math.floor((lon - lon0) * px)];
        // Forest; or open natural ground (shrubs, grass, bare rock, snow and ice, moss and lichen).
        const tree = cls === 10;
        if (!tree && cls !== 20 && cls !== 30 && cls !== 60 && cls !== 70 && cls !== 100) continue;
        const z = h[j * TILE + i];
        const bin = Math.floor(z / BIN);
        if (bin < 0 || bin >= BINS) continue;
        // Which way the ground faces (downhill), from its neighbours.
        const ge = (h[j * TILE + i + 1] - h[j * TILE + i - 1]) / (2 * dxM);
        const gn = (h[(j - 1) * TILE + i] - h[(j + 1) * TILE + i]) / (2 * dyM);
        add(cell, 4, bin, tree);
        if (Math.hypot(ge, gn) < 0.09) continue; // flatter than 5°: faces nowhere
        const facing = ((Math.atan2(-ge, -gn) * 180) / Math.PI + 360) % 360;
        add(cell, Math.floor(((facing + 45) % 360) / 90), bin, tree);
      }
    }
  });
}
await browser.close();

// ---- Forest top and tree limit per cell and aspect ----
const NONE = -1, ABOVE = -2;
function edges(counts) {
  // counts: [tree, open] per bin, summed over the neighbourhood.
  let top = -1, summit = -1;
  for (let b = BINS - 1; b >= 0; b--) if (counts[b * 2] + counts[b * 2 + 1] >= MIN_STEP) { top = b; break; }
  for (let b = BINS - 1; b >= 0; b--) if (counts[b * 2] + counts[b * 2 + 1] > 0) { summit = b; break; }
  if (top < 0) return { forest: NONE, trees: NONE, top: NONE };
  const frac = (b) => {
    // Two steps together (100 m), for steadier fractions.
    let t = 0, a = 0;
    for (const k of [b, b + 1]) if (k < BINS) { t += counts[k * 2]; a += counts[k * 2] + counts[k * 2 + 1]; }
    return a >= MIN_STEP ? t / a : null;
  };
  let forest = ABOVE, trees = ABOVE;
  for (let b = top; b >= 0; b--) {
    const f = frac(b);
    if (f === null) continue;
    if (f >= FOREST) { forest = (b + 1) * BIN; break; }
  }
  if (forest !== ABOVE) for (let b = forest / BIN; b <= top; b++) {
    const f = frac(b);
    if (f !== null && f < TREES) { trees = b * BIN; break; }
  }
  // No step is half forest at all: open country, not trees to the summits. The heights come from the cells nearby, with nothing to stay above.
  else return { forest: NONE, trees: NONE, top: NONE };
  // An edge counts only with enough open ground above it: a step for the forest
  // top, two (100 m) for the tree limit. A ski area's cleared runs or a rocky
  // summit knob on a forested mountain is not the alpine.
  const above = (edge) => { let n = 0; for (let b = edge / BIN; b <= top; b++) if (counts[b * 2] + counts[b * 2 + 1] >= MIN_STEP) n++; return n; };
  if (forest !== ABOVE && above(forest) < 1) forest = ABOVE;
  if (trees !== ABOVE && above(trees) < 2) trees = ABOVE;
  // ABOVE: the trees reach the highest ground here, so the edge is above every summit nearby, even the small ones too few to count.
  return { forest, trees, top: (summit + 1) * BIN };
}

const cells = [...index.keys()].map((k) => k.split(',').map(Number));
const result = new Map(); // key -> [aspect][forest, trees] (m), NaN unknown
const tops = new Map();
for (const [r, c] of cells) {
  const out = [], low = [];
  for (let a = 0; a < ASPECTS; a++) {
    const sum = new Uint32Array(BINS * 2);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const n = index.get(cellKey(r + dr, c + dc));
      if (n === undefined) continue;
      const base = (n * ASPECTS + a) * BINS * 2;
      for (let k = 0; k < BINS * 2; k++) sum[k] += hist[base + k];
    }
    const e = edges(sum);
    out.push([e.forest >= 0 ? e.forest : NaN, e.trees >= 0 ? e.trees : NaN]);
    // Where the trees reach the top, the real height is above the top of the ground.
    low.push([e.forest === ABOVE ? e.top : 0, e.trees === ABOVE ? e.top : 0]);
  }
  result.set(cellKey(r, c), out);
  tops.set(cellKey(r, c), low);
}

// Fill the unknowns from the nearest known cells (inverse distance, rings out to 8 cells). Not kept above the cell's own
// summits (as until Jan 1 2027): steep coast peaks read as bush to the top, and the Lions then had no alpine at all.
const filled = new Map();
for (const [r, c] of cells) {
  const own = result.get(cellKey(r, c)), low = tops.get(cellKey(r, c));
  const vals = own.map((v) => v.slice());
  for (let a = 0; a < ASPECTS; a++) for (let e = 0; e < 2; e++) {
    if (!Number.isNaN(vals[a][e])) continue;
    let sw = 0, sv = 0;
    for (let ring = 1; ring <= 8 && sw === 0; ring++) {
      for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const v = result.get(cellKey(r + dr, c + dc))?.[a][e];
        if (v === undefined || Number.isNaN(v)) continue;
        const w = 1 / (dr * dr + dc * dc);
        sw += w; sv += w * v;
      }
    }
    // An aspect with no answer falls back to all aspects together.
    if (sw === 0 && a < 4) vals[a][e] = NaN;
    // With no neighbour that has one, trees to the summits keep the edge just above them.
    else vals[a][e] = sw ? sv / sw : low[a][e] > 0 ? low[a][e] : NaN;
  }
  for (let a = 0; a < 4; a++) for (let e = 0; e < 2; e++) if (Number.isNaN(vals[a][e])) vals[a][e] = vals[4][e];
  for (let a = 0; a < ASPECTS; a++) if (vals[a][1] < vals[a][0]) vals[a][1] = vals[a][0];
  filled.set(cellKey(r, c), vals);
}

// Light smoothing (the cell and its neighbours, the cell counting double), then 20 m steps in one byte each.
const blocks = {};
let written = 0, unknown = 0;
for (const [r, c] of cells) {
  const vals = [];
  for (let a = 0; a < ASPECTS; a++) for (let e = 0; e < 2; e++) {
    let sw = 0, sv = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const v = filled.get(cellKey(r + dr, c + dc))?.[a][e];
      if (v === undefined || Number.isNaN(v)) continue;
      const w = dr === 0 && dc === 0 ? 2 : 1;
      sw += w; sv += w * v;
    }
    vals.push(sw ? Math.min(254, Math.round(sv / sw / STEP)) : 255);
  }
  if (vals.includes(255)) unknown++;
  // Blocks of 1° by 1°: 20 rows by 16 columns.
  const br = Math.floor(r / 20), bc = Math.floor(c / 16);
  const key = `${br},${bc}`;
  blocks[key] ??= new Uint8Array(20 * 16 * 10).fill(255);
  blocks[key].set(vals, ((r - br * 20) * 16 + (c - bc * 16)) * 10);
  written++;
}

const doc = {
  about: 'Where the trees stop inside Avalanche Canada\'s forecast areas and the US avalanche centres\' zones, for the avalanche bands. Made by tools/build-treeline.mjs.',
  sources: [
    'ESA WorldCover 10 m 2021 v200, CC BY 4.0: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',
    'Mapterhorn terrain (https://mapterhorn.com/attribution)',
    'Forecast areas: Avalanche Canada; US zones: avalanche.org (National Avalanche Center)',
  ],
  built: new Date().toISOString().slice(0, 10),
  cell: [DLAT, DLON],
  step: STEP,
  block: [20, 16],
  // Each cell: 10 bytes, in steps of `step` metres (255 = unknown): for north, east, south,
  // west and all aspects, the forest top then the tree limit.
  layout: 'N forest, N trees, E forest, E trees, S forest, S trees, W forest, W trees, all forest, all trees',
  blocks: Object.fromEntries(Object.entries(blocks).map(([k, v]) => [k, Buffer.from(v).toString('base64')])),
};
mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT, JSON.stringify(doc));
console.error(`${written} cells (${unknown} with gaps) in ${Object.keys(blocks).length} blocks → ${OUT} (${(JSON.stringify(doc).length / 1024).toFixed(0)} kB)`);
