#!/usr/bin/env node
// Build public/ski/: every downhill ski resort in the world, its runs and its
// lifts, from OpenSkiMap's daily files (made from OpenStreetMap, ODbL). The app
// reads only the squares on screen (app/map/ski.ts; the layout is core/ski/ski.ts).
//
//   mkdir ski-data && cd ski-data
//   for f in ski_areas lifts runs; do curl --compressed -O https://tiles.openskimap.org/geojson/$f.geojson; done
//   node tools/build-ski.mjs --dir=ski-data
//
// The three files are about 1 GB; run by hand, once or twice a winter. Needs
// Node 22.18 or newer (it loads core/ski/ski.ts directly).
//
// Kept: lifts and runs in operation, in areas for downhill skiing; and cable
// cars, gondolas and chairlifts elsewhere. Lines are simplified to 4 m. An area
// OpenSkiMap knows only as a point gets an outline drawn round its runs and lifts.
import { createReadStream, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { GRADES, cellOf, gradeOf, metres, packLine } from '../core/ski/ski.ts';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const DIR = args.dir ?? '.';
const OUT = args.out ?? 'public/ski';
const TOLERANCE = 4;
const AREA_TOLERANCE = 25;
const SIGHTSEEING = new Set(['cable_car', 'gondola', 'chair_lift']);

/** The features of one file, a line at a time (they are too big to read whole). */
async function* features(name) {
  for await (const line of createInterface({ input: createReadStream(join(DIR, `${name}.geojson`)) })) {
    const text = line.trim().replace(/,$/, '');
    if (!text.startsWith('{') || !text.endsWith('}') || text.startsWith('{"type":"FeatureCollection"')) continue;
    yield JSON.parse(text);
  }
}

/** Douglas-Peucker, in metres. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const k = 111320 * Math.cos((points[0][1] * Math.PI) / 180);
  const xy = points.map((p) => [p[0] * k, p[1] * 111320]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a], dx = xy[b][0] - ax, dy = xy[b][1] - ay, len = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = xy[i][0] - ax, y = xy[i][1] - ay;
      const t = len ? Math.max(0, Math.min(1, (x * dx + y * dy) / len)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' || g.type === 'Polygon' ? g.coordinates : []);
const round = (v) => (Number.isFinite(v) ? Math.round(v) : null);

/** An outline round lines: everything within about 150 m of them, gaps closed, corners rounded. */
function outlineAround(lines) {
  const STEP = 60, GROW = 5, BACK = 3, PAD = GROW + 2;
  let w = 180, s = 90, e = -180, n = -90;
  for (const l of lines) for (const [x, y] of l) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const kx = 111320 * Math.cos((((s + n) / 2) * Math.PI) / 180), ky = 111320;
  const W = Math.ceil(((e - w) * kx) / STEP) + PAD * 2 + 1, H = Math.ceil(((n - s) * ky) / STEP) + PAD * 2 + 1;
  if (W * H > 4e6) return [];
  let mask = new Uint8Array(W * H);
  const mark = (x, y) => { mask[Math.round(((y - s) * ky) / STEP + PAD) * W + Math.round(((x - w) * kx) / STEP + PAD)] = 1; };
  for (const l of lines) for (let i = 0; i < l.length; i++) {
    const a = l[Math.max(0, i - 1)], b = l[i], m = Math.max(1, Math.ceil(metres(a, b) / (STEP / 2)));
    for (let j = 0; j <= m; j++) mark(a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m);
  }
  const disc = (r) => { const d = []; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + 1) d.push([x, y]); return d; };
  /** Spread one value into its neighbours: 1 grows the shape, 0 shrinks it. */
  const spread = (value, r) => {
    const out = mask.slice(), d = disc(r);
    for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) if (mask[y * W + x] === value) for (const [dx, dy] of d) out[(y + dy) * W + x + dx] = value;
    mask = out;
  };
  spread(1, GROW); spread(0, BACK);
  // Walk the edges between inside and outside, the inside on the left.
  const next = new Map();
  const edge = (x1, y1, x2, y2) => { const k = y1 * (W + 1) + x1; (next.get(k) ?? next.set(k, []).get(k)).push(y2 * (W + 1) + x2); };
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x, y)) {
    if (!inside(x, y - 1)) edge(x, y, x + 1, y);
    if (!inside(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
    if (!inside(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
    if (!inside(x - 1, y)) edge(x, y + 1, x, y);
  }
  const rings = [];
  for (const start of [...next.keys()]) while (next.get(start)?.length) {
    const ring = [];
    let at = start;
    do { ring.push([at % (W + 1), Math.floor(at / (W + 1))]); at = next.get(at).pop(); } while (at !== start);
    let twice = 0;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; twice += p[0] * q[1] - q[0] * p[1]; });
    if (twice > 0) rings.push(ring); // outer edges only: a clearing inside the resort is still the resort
  }
  return rings.map((ring) => {
    // Middles of steps, then the corners rounded off.
    const mid = ring.map((p, i) => { const q = ring[(i + 1) % ring.length]; return [w + (((p[0] + q[0]) / 2 - PAD - 0.5) * STEP) / kx, s + (((p[1] + q[1]) / 2 - PAD - 0.5) * STEP) / ky]; });
    const few = simplify([...mid, mid[0]], 45).slice(0, -1);
    const soft = few.flatMap((p, i) => { const q = few[(i + 1) % few.length]; return [[p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]]; });
    return [...soft, soft[0]];
  });
}

const cells = new Map();
const cell = (p) => { const k = cellOf(p[0], p[1]); return cells.get(k) ?? cells.set(k, { areas: [], lifts: [], runs: [] }).get(k); };

const areas = new Map();
for await (const f of features('ski_areas')) {
  const p = f.properties;
  if (p.status !== 'operating' || !p.activities.includes('downhill')) continue;
  const g = f.geometry;
  areas.set(p.id, { name: p.name ?? '', point: g.type === 'Point' ? g.coordinates : null, rings: g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((c) => c[0]) : [], lifts: 0, lines: [], lo: Infinity, hi: -Infinity });
}
/** The operating downhill areas a lift or run belongs to, told about its line and heights. */
function belongs(f, lines) {
  const mine = f.properties.skiAreas.map((a) => areas.get(a.properties.id)).filter(Boolean);
  for (const a of mine) {
    if (!a.rings.length) a.lines.push(...lines);
    for (const l of lines) for (const c of l) if (Number.isFinite(c[2])) { a.lo = Math.min(a.lo, c[2]); a.hi = Math.max(a.hi, c[2]); }
  }
  return mine;
}

for await (const f of features('lifts')) {
  const p = f.properties, lines = linesOf(f.geometry);
  if (p.status !== 'operating' || !lines.length) continue;
  const mine = belongs(f, lines);
  if (!mine.length && !SIGHTSEEING.has(p.liftType)) continue;
  for (const a of mine) a.lifts++;
  for (const line of lines) {
    let length = 0;
    for (let i = 1; i < line.length; i++) length += metres(line[i - 1], line[i]);
    const ends = [line[0][2], line.at(-1)[2]];
    cell(line[0]).lifts.push([p.name ?? '', p.liftType, mine[0]?.name ?? '', Math.round(length), round(Math.min(...ends)), round(Math.max(...ends)), packLine(simplify(line, TOLERANCE))]);
  }
}
for await (const f of features('runs')) {
  const p = f.properties, lines = linesOf(f.geometry);
  if (!p.uses.includes('downhill') || !lines.length || (p.status && p.status !== 'operating')) continue;
  if (!belongs(f, lines).length) continue;
  cell(lines[0][0]).runs.push([p.name ?? '', GRADES.indexOf(gradeOf(p.difficulty)), f.geometry.type === 'Polygon' ? 1 : 0, ...lines.map((l) => packLine(simplify(l, TOLERANCE)))]);
}
let drawn = 0;
for (const a of areas.values()) {
  if (!a.lifts && !a.lines.length && !a.rings.length) continue;
  const own = a.rings.length > 0;
  const rings = own ? a.rings.map((r) => simplify(r, AREA_TOLERANCE)) : outlineAround(a.lines);
  if (!rings.length) continue;
  if (!own) drawn++;
  let w = 180, s = 90, e = -180, n = -90;
  for (const r of rings) for (const [x, y] of r) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const at = [+((w + e) / 2).toFixed(4), +((s + n) / 2).toFixed(4)];
  cell(at).areas.push([a.name, ...at, round(a.lo), round(a.hi), a.lifts, rings.map(packLine)]);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let bytes = 0, biggest = 0;
for (const [k, v] of cells) { const s = JSON.stringify(v); bytes += s.length; biggest = Math.max(biggest, s.length); writeFileSync(join(OUT, `${k}.json`), s); }
const built = statSync(join(DIR, 'runs.geojson')).mtime.toISOString().slice(0, 10);
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ built, cells: [...cells.keys()].sort() }));
const total = (k) => [...cells.values()].reduce((t, c) => t + c[k].length, 0);
console.log(`${cells.size} squares, ${(bytes / 1e6).toFixed(1)} MB, biggest ${(biggest / 1e6).toFixed(2)} MB; ${total('areas')} areas (${drawn} outlines drawn), ${total('lifts')} lifts, ${total('runs')} runs`);
