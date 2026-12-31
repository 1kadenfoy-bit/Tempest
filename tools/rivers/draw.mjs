// Draws river lines (and rapids) into a tile file: what the Rivers layer's two
// line builders share (lines.mjs for BC, canada.mjs for the rest of Canada).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { writePmtiles, zxyToTileId } from '../../core/pmtiles/writer.ts';
import { clip, simplify } from './lib.mjs';
import { encodeTile } from './tiles.mjs';

export const MIN_ZOOM = 4, MAX_ZOOM = 10, EXTENT = 4096;
/** The smallest river drawn at each zoom, by the land it drains (km²). */
export const SMALLEST = { 4: 8000, 5: 3000, 6: 1200, 7: 500, 8: 200, 9: 80, 10: 30 };
/** A river further than this (km) from any gauge has no estimate and is left out. */
export const FAR_KM = 160;
/** A piece's points may be this far off (tile units): under half a screen pixel, and about 6 m at the closest zoom, which is drawn larger from there on. */
const OFF = 3, OFF_CLOSEST = 1;
/** Lines run this far past a tile's side (tile units), so no gap shows. */
const PAST = 64;

const across = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const down = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;

/** What another tile file holds in a tile: its rivers and rapids, as drawn there. */
function readerOf(file) {
  if (!file || !existsSync(file)) return async () => ({ rivers: [], rapids: [] });
  const bytes = readFileSync(file);
  const archive = new PMTiles({ getKey: () => file, getBytes: async (offset, length) => ({ data: new Uint8Array(bytes.subarray(offset, offset + length)).buffer }) }, undefined, async (data, how) => (how === 2 ? new Uint8Array(gunzipSync(new Uint8Array(data))).buffer : data));
  return async (z, x, y) => {
    const got = await archive.getZxy(z, x, y), layers = got ? new VectorTile(new PbfReader(got.data)).layers : {};
    const all = (l) => Array.from({ length: l?.length ?? 0 }, (_, k) => { const f = l.feature(k); return { props: f.properties, parts: f.loadGeometry() }; });
    return { rivers: all(layers.rivers), rapids: all(layers.rapids) };
  };
}

/** Writes `drawn` ({ props: { a: land km², … }, points }) and `spots` as tiles; a tile the file `beside` also has takes its lines in. */
export async function drawTiles(file, drawn, spots, beside, about) {
  const tiles = [], other = readerOf(beside), box = [180, 90, -180, -90];
  for (const { points } of drawn) for (const p of points) { box[0] = Math.min(box[0], p.lon); box[1] = Math.min(box[1], p.lat); box[2] = Math.max(box[2], p.lon); box[3] = Math.max(box[3], p.lat); }
  for (let z = MIN_ZOOM; z <= MAX_ZOOM; z++) {
    const held = new Map();
    const at = (x, y) => { const key = `${x},${y}`; if (!held.has(key)) held.set(key, { x, y, rivers: [], rapids: [] }); return held.get(key); };
    for (const { props, points } of drawn) {
      if (props.a < SMALLEST[z]) continue;
      const line = simplify(points.map((p) => ({ x: across(p.lon, z) * EXTENT, y: down(p.lat, z) * EXTENT })), z === MAX_ZOOM ? OFF_CLOSEST : OFF);
      const xs = line.map((p) => p.x), ys = line.map((p) => p.y), first = (v) => Math.floor((Math.min(...v) - PAST) / EXTENT), last = (v) => Math.floor((Math.max(...v) + PAST) / EXTENT);
      for (let x = first(xs); x <= last(xs); x++) for (let y = first(ys); y <= last(ys); y++) {
        const parts = clip(line.map((p) => ({ x: p.x - x * EXTENT, y: p.y - y * EXTENT })), -PAST, EXTENT + PAST)
          .map((part) => part.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })).filter((p, k, all) => !k || p.x !== all[k - 1].x || p.y !== all[k - 1].y)).filter((part) => part.length > 1);
        if (parts.length) at(x, y).rivers.push({ props, parts });
      }
    }
    if (z === MAX_ZOOM) for (const s of spots) {
      const px = across(s.lon, z), py = down(s.lat, z), x = Math.floor(px), y = Math.floor(py);
      at(x, y).rapids.push({ props: { ...(s.name ? { name: s.name } : {}), ...(s.cls ? { cls: s.cls } : {}) }, parts: [[{ x: Math.round((px - x) * EXTENT), y: Math.round((py - y) * EXTENT) }]] });
    }
    let bytes = 0;
    for (const t of held.values()) {
      const more = await other(z, t.x, t.y);
      const data = gzipSync(encodeTile([{ name: 'rivers', kind: 2, features: [...t.rivers, ...more.rivers] }, { name: 'rapids', kind: 1, features: [...t.rapids, ...more.rapids] }].filter((l) => l.features.length), EXTENT), { level: 9 });
      bytes += data.length;
      tiles.push({ tileId: zxyToTileId(z, t.x, t.y), data: new Uint8Array(data) });
    }
    console.error(`zoom ${z}: ${held.size} tiles, ${(bytes / 1e6).toFixed(2)} MB`);
  }
  const archive = await writePmtiles(tiles.sort((a, b) => a.tileId - b.tileId), {
    bbox: box, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, tileType: 1, tileCompression: 2,
    metadata: {
      ...about,
      built: new Date().toISOString().slice(0, 10),
      vector_layers: [{ id: 'rivers', fields: { a: 'Number' }, minzoom: MIN_ZOOM, maxzoom: MAX_ZOOM }, { id: 'rapids', fields: { name: 'String', cls: 'String' }, minzoom: MAX_ZOOM, maxzoom: MAX_ZOOM }],
    },
  });
  writeFileSync(file, archive);
  console.error(`${file}: ${(archive.length / 1e6).toFixed(2)} MB, ${tiles.length} tiles`);
}
