// Named trails for the Routes layer's search and list, cut out of the base map
// files already on disk (like the peaks file, tools/lib/peaks.mjs).
//
// The base map names its trails only in its zoom-14 tiles (the detail pieces),
// so a map zoomed out has no trail names to search. This reads those tiles once,
// at build time, joins each name's pieces into whole trails (core/routes/join.ts),
// and writes one small file the app searches and lists from, offline too.
//
//   { version: 1, coverage: [file, ...],
//     trails: [[name, metres, flags, [lng, lat, lng, lat, ...]], ...] }
//
// flags: 1 = a campsite within 150 m of the trail. Lines are simplified to 8 m
// and rounded to 5 decimals (about a metre).
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { lonToX, latToY } from './pmtiles-cut.mjs';
import { joinTrails, lineLength, metres, simplifyLine } from '../../core/routes/join.ts';

export const TRAILS_FILE = 'public/places/trails.json';
/** Trails shorter than this are left out of the list (connectors, short spurs). */
const MIN_M = 300;
const CAMP_M = 150;

class DiskSource {
  constructor(path) { this.path = path; this.fd = openSync(path, 'r'); this.size = fstatSync(this.fd).size; }
  getKey() { return this.path; }
  async getBytes(offset, length) {
    const buf = Buffer.alloc(length);
    readSync(this.fd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
  close() { closeSync(this.fd); }
}

/** Files whose deepest tiles carry trail names (zoom 14 and deeper). */
const named = (f) => f.maxzoom >= 14 && (f.tile || f.bbox);

export function trailsOutOfDate(manifest, out = TRAILS_FILE) {
  if (!existsSync(out)) return true;
  const have = new Set(JSON.parse(readFileSync(out, 'utf8')).coverage ?? []);
  return manifest.files.filter(named).some((f) => !have.has(f.file) && existsSync(`public/tiles/${f.file}`));
}

export async function buildTrails(dir, manifest, log = console.error, out = TRAILS_FILE) {
  const pieces = new Map(); // name -> lines
  const camps = [];
  const covered = [];
  for (const f of manifest.files.filter(named)) {
    const path = `${dir}/${f.file}`;
    if (!existsSync(path)) continue;
    // Names are in the zoom-14 tiles; deeper pieces (zoom 15) repeat them.
    const z = 14;
    const range = f.tile
      ? (() => { const [pz, px, py] = f.tile; const s = 2 ** (z - pz); return { x0: px * s, x1: (px + 1) * s - 1, y0: py * s, y1: (py + 1) * s - 1 }; })()
      : { x0: lonToX(f.bbox[0], z), x1: lonToX(f.bbox[2], z), y0: latToY(f.bbox[3], z), y1: latToY(f.bbox[1], z) };
    const src = new DiskSource(path);
    const archive = new PMTiles(src);
    let found = 0;
    for (let x = range.x0; x <= range.x1; x++) {
      for (let y = range.y0; y <= range.y1; y++) {
        const t = await archive.getZxy(z, x, y);
        if (!t) continue;
        let data = new Uint8Array(t.data);
        if (data[0] === 0x1f && data[1] === 0x8b) data = gunzipSync(data);
        const layers = new VectorTile(new PbfReader(data)).layers;
        const roads = layers.roads;
        for (let i = 0; roads && i < roads.length; i++) {
          const feat = roads.feature(i);
          const { kind, kind_detail: detail, name } = feat.properties;
          // Tracks (forest roads) are left out: the list is for trails.
          if (kind !== 'path' || detail === 'track' || !name) continue;
          const g = feat.toGeoJSON(x, y, z).geometry;
          const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
          const list = pieces.get(String(name)) ?? [];
          list.push(...lines);
          pieces.set(String(name), list);
          found++;
        }
        const pois = layers.pois;
        for (let i = 0; pois && i < pois.length; i++) {
          const feat = pois.feature(i);
          if (feat.properties.kind === 'camp_site') camps.push(feat.toGeoJSON(x, y, z).geometry.coordinates);
        }
      }
    }
    src.close();
    covered.push(f.file);
    log(`trails: ${f.file}: ${found} trail pieces`);
  }
  const trails = [];
  for (const [name, lines] of pieces) {
    for (const line of joinTrails(lines)) {
      const m = lineLength(line);
      if (m < MIN_M) continue;
      const simple = simplifyLine(line, 8);
      const camp = camps.some((c) => simple.some((p) => Math.abs(p[1] - c[1]) < 0.003 && metres(p, c) <= CAMP_M)) ? 1 : 0;
      trails.push([name, Math.round(m), camp, simple.flatMap(([lng, lat]) => [+lng.toFixed(5), +lat.toFixed(5)])]);
    }
  }
  trails.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  mkdirSync(out.slice(0, out.lastIndexOf('/')), { recursive: true });
  writeFileSync(out, JSON.stringify({ version: 1, coverage: covered, trails }));
  log(`${out}: ${trails.length} trails`);
  return trails;
}
