// Named trails for the Routes layer's search and list, cut out of the base map
// files already on disk (like the peaks file, tools/lib/peaks.mjs).
//
// The base map names its trails only in its zoom-14 tiles (the detail pieces),
// so a map zoomed out has no trail names to search. This reads those tiles once,
// at build time, joins each name's pieces into whole trails (core/routes/join.ts),
// and writes one small file the app searches and lists from, offline too.
//
//   { version: 1, coverage: [file, ...],
//     trails: [[name, metres, flags, [lng, lat, lng, lat, ...]], ...],
//     hikes: [[place, metres, kind, [trail, ...], [lng, lat, ...]], ...],
//     places: [[name, kind, lng, lat], ...],
//     starts: [lng, lat, lng, lat, ...] }
//
// flags: 1 = a campsite within 150 m of the trail. Hikes (Kaden, Dec 12): the
// way from the nearest trailhead to each peak, lake, hut or campsite the trails
// reach, over as many trails as it takes (core/routes/hikes.ts), with the trails
// it follows. Places: the named peaks, lakes, huts and campsites near the trails,
// so a route's key points are named whatever the map has loaded. Lines are simplified to 1 m and rounded to 5 decimals (about a metre).
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { lonToX, latToY } from './pmtiles-cut.mjs';
import { joinTrails, lineLength, metres, simplifyLine } from '../../core/routes/join.ts';
import { Grid, hikesTo } from '../../core/routes/hikes.ts';

export const TRAILS_FILE = 'public/places/trails.json';
/** Trails shorter than this are left out of the list (connectors, short spurs). */
const MIN_M = 300;
/**
 * A listed line is kept within this many metres of the map's own. It was 8 until
 * Dec 23 2026: that cut switchbacks short (hikes measured 2% short on average,
 * the twistiest 4.5%; at 3 m, 0.7% and 1.8%) and put steep ground a few metres off the trail.
 * It was 3 until Dec 25 2026: on the watch's map the tips of the switchbacks were still cut (Kaden: "look at how
 * course the saved file is vs the garmin trail"). At 1 m the file is 4.5 MB instead of 2.7 (1.1 MB sent instead of 0.7).
 */
const LINE_M = 1;
const CAMP_M = 150;
/** The base map's point kinds that make a sensible start or end. */
const START_KINDS = new Set(['parking', 'trailhead', 'camp_site', 'caravan_site', 'alpine_hut', 'wilderness_hut', 'hotel', 'hostel', 'chalet', 'lodge', 'resort', 'winter_sports', 'ski', 'ski_resort', 'picnic_site', 'visitor_centre', 'ranger_station']);
/** Places only reached on foot: a trail tapped on the map may start at one, but a hike starts where a road arrives. */
const BACKCOUNTRY_KINDS = new Set(['camp_site', 'alpine_hut', 'wilderness_hut']);

/** A point inside a ring (even-odd rule). */
function inside([px, py], ring) {
  let k = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) k = !k;
  }
  return k;
}

const boxOf = (ring) => {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [w, s, e, n];
};

/** Every point of the lake whose piece is `first`: the pieces that overlap it, and those that overlap them. */
function lakeShore(pieces, first) {
  pieces.boxes ??= pieces.map(boxOf);
  const boxes = pieces.boxes;
  const seen = new Set([first]);
  const todo = [first];
  const out = [];
  while (todo.length) {
    const i = todo.pop();
    out.push(...pieces[i]);
    const [w, s, e, n] = boxes[i];
    for (let j = 0; j < pieces.length; j++) {
      if (seen.has(j)) continue;
      const b = boxes[j];
      if (b[0] > e || b[2] < w || b[1] > n || b[3] < s) continue;
      const step = Math.max(1, Math.floor(pieces[j].length / 60));
      let touch = false;
      for (let k = 0; k < pieces[j].length && !touch; k += step) touch = inside(pieces[j][k], pieces[i]);
      for (let k = 0; k < pieces[i].length && !touch; k += step) touch = inside(pieces[i][k], pieces[j]);
      if (touch) { seen.add(j); todo.push(j); }
    }
  }
  return out;
}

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
  const file = JSON.parse(readFileSync(out, 'utf8'));
  // A file from before the starts were kept (Dec 15 2026), or with coarser lines, is built again.
  if (!file.starts || file.lineM !== LINE_M) return true;
  const have = new Set(file.coverage ?? []);
  return manifest.files.filter(named).some((f) => !have.has(f.file) && existsSync(`public/tiles/${f.file}`));
}

export async function buildTrails(dir, manifest, log = console.error, out = TRAILS_FILE) {
  const pieces = new Map(); // name -> lines
  const camps = [];
  const onFoot = [];
  // For the hikes: every path (tracks too), the roads they meet, car parks and the places hikers walk to.
  const paths = [];
  const roadPts = [];
  const parking = [];
  const dests = [];
  const lakePieces = [];
  const lakeLabels = [];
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
          if (kind !== 'path' && kind !== 'minor_road' && kind !== 'major_road' && kind !== 'highway') continue;
          const g = feat.toGeoJSON(x, y, z).geometry;
          const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
          if (kind !== 'path') {
            // Roads: where a trail meets one is a trailhead. Points about every 20 m.
            for (const l of lines) for (let k = 0; k < l.length; k++) {
              roadPts.push(l[k]);
              const b = l[k + 1];
              if (!b) continue;
              const n = Math.floor(metres(l[k], b) / 20);
              for (let j = 1; j < n; j++) roadPts.push([l[k][0] + ((b[0] - l[k][0]) * j) / n, l[k][1] + ((b[1] - l[k][1]) * j) / n]);
            }
            continue;
          }
          paths.push(...lines);
          // Tracks (forest roads) are left out of the list: it is for trails.
          if (detail === 'track' || !name) continue;
          const list = pieces.get(String(name)) ?? [];
          list.push(...lines);
          pieces.set(String(name), list);
          found++;
        }
        const pois = layers.pois;
        for (let i = 0; pois && i < pois.length; i++) {
          const feat = pois.feature(i);
          const { kind, name } = feat.properties;
          const g = feat.toGeoJSON(x, y, z).geometry;
          if (g.type !== 'Point') continue;
          if (kind === 'camp_site') camps.push(g.coordinates);
          // Logical places to start and end a hike (Kaden, Dec 15 2026): car parks and trailheads, lodges and ski
          // areas, campsites and picnic or visitor areas; and below, where a trail meets a road.
          if (START_KINDS.has(kind)) (BACKCOUNTRY_KINDS.has(kind) ? onFoot : parking).push(g.coordinates);
          const dk = kind === 'peak' ? 'peak' : kind === 'camp_site' ? 'camp' : ['alpine_hut', 'wilderness_hut', 'shelter', 'hut'].includes(kind) ? 'hut' : null;
          if (dk && name) dests.push({ name: String(name), kind: dk, at: g.coordinates });
        }
        // Lakes: the base map names them at a point in the middle, and draws them as shapes without names:
        // the shape around the name is its shore.
        const water = layers.water;
        for (let i = 0; water && i < water.length; i++) {
          const feat = water.feature(i);
          const { kind, kind_detail: detail, name } = feat.properties;
          if (kind !== 'lake' && detail !== 'lake') continue;
          const g = feat.toGeoJSON(x, y, z).geometry;
          if (g.type === 'Point' && name) lakeLabels.push({ name: String(name), at: g.coordinates });
          if (g.type === 'Polygon') lakePieces.push(g.coordinates[0]);
          if (g.type === 'MultiPolygon') for (const p of g.coordinates) lakePieces.push(p[0]);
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
      const simple = simplifyLine(line, LINE_M);
      const camp = camps.some((c) => simple.some((p) => Math.abs(p[1] - c[1]) < 0.003 && metres(p, c) <= CAMP_M)) ? 1 : 0;
      trails.push([name, Math.round(m), camp, simple.flatMap(([lng, lat]) => [+lng.toFixed(5), +lat.toFixed(5)])]);
    }
  }
  trails.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  // Lakes: a lake is cut into pieces at the tile edges, and its name sits in one piece. Pieces that
  // overlap (each tile carries a margin of its neighbours) are one lake; its whole outline is its shore.
  for (const l of lakeLabels) {
    const at = lakePieces.findIndex((r) => inside(l.at, r));
    dests.push({ name: l.name, kind: 'lake', at: l.at, shore: at >= 0 ? lakeShore(lakePieces, at) : [] });
  }

  // Trailheads: the ends of trails that meet a road, and car parks.
  const roads = new Grid(roadPts, 0.002);
  const starts = [...parking];
  for (const l of paths) for (const end of [l[0], l[l.length - 1]]) if (roads.nearest(end, 25) >= 0) starts.push(end);
  const namedLines = [...pieces].flatMap(([name, lines]) => lines.map((line) => ({ name, line })));
  // A hike starts where a road arrives (a backcountry campsite or hut is a place to reach, not to start).
  const hikes = hikesTo(paths, namedLines, starts, dests).map((h) => [
    h.name, Math.round(h.m), h.kind, h.via, simplifyLine(h.line, LINE_M).flatMap(([lng, lat]) => [+lng.toFixed(5), +lat.toFixed(5)]),
  ]);
  hikes.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  // Places near the trails, each once (a label repeats in the tiles beside it).
  const pathPts = new Grid(paths.flat(), 0.002);
  const places = [];
  const seenPlace = new Set();
  for (const d of dests) {
    const key = `${d.kind}|${d.name}|${d.at[0].toFixed(3)}|${d.at[1].toFixed(3)}`;
    if (seenPlace.has(key) || pathPts.nearest(d.at, d.kind === 'lake' ? 1500 : 300) < 0) continue;
    seenPlace.add(key);
    places.push([d.name, d.kind, +d.at[0].toFixed(5), +d.at[1].toFixed(5)]);
  }

  mkdirSync(out.slice(0, out.lastIndexOf('/')), { recursive: true });
  // The starts themselves, so a trail tapped on the map starts at its end nearest one (rounded to about 100 m, once each).
  const startKeys = new Set();
  const startsOut = [];
  for (const [lng, lat] of [...starts, ...onFoot]) {
    const k = `${lng.toFixed(3)},${lat.toFixed(3)}`;
    if (startKeys.has(k)) continue;
    startKeys.add(k);
    startsOut.push(+lng.toFixed(3), +lat.toFixed(3));
  }
  writeFileSync(out, JSON.stringify({ version: 1, lineM: LINE_M, coverage: covered, trails, hikes, places, starts: startsOut }));
  log(`${out}: ${trails.length} trails, ${hikes.length} hikes (from ${starts.length} trailheads), ${places.length} places`);
  return trails;
}
