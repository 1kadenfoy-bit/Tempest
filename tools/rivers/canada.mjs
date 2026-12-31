// Makes the river lines of Canada outside BC:
//
//   public/rivers/canada.pmtiles the rivers as lines, each with the land it
//                                drains and the gauges its size is estimated
//                                from; a tile that BC reaches into holds BC's
//                                lines and rapids too
//
//   node --experimental-strip-types tools/rivers/canada.mjs <cache folder>
//
// Run after build.mjs and lines.mjs, whose files it reads. A fresh cache
// downloads about 200 MB. With --us it makes the same of the United States,
// public/rivers/usa.pmtiles, after usa.mjs and with its cache folder; a tile
// Canada reaches into holds Canada's lines too. Sources, read December 31, 2026:
// - OpenStreetMap (ODbL), as Protomaps builds the app's own base map from it:
//   the rivers' lines, so they lie on the water the map draws, and the lakes
//   they stop at. Most of Canada's were brought in from the federal survey.
// - GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0: how much land each river drains, what
//   it flows into and how much water it usually carries. A line carries the
//   gauges along its river as in lines.mjs, and `x`, how many tenths as wide its
//   likely range is; each gauge's usual flow is written into its list.
//
// Only rivers within reach of a gauge are read. A line stops at a lake's shore
// and goes on where the river leaves it.
import { appendFileSync, createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { mb, openArchive, planBytes, planTiles } from '../lib/pmtiles-cut.mjs';
import { clip, cutUp, isLake, km, rapidsOf, landOf, neighbours, outside } from './lib.mjs';
import { drawTiles, EXTENT, FAR_KM, MAX_ZOOM, SMALLEST } from './draw.mjs';
import { joinedAt } from './net.mjs';
import { reachesUnder, wideAt } from './reach-net.mjs';
import { BOX, each, US_BOX } from './sources.mjs';
import { reachSystem } from './system.mjs';

registerHooks({ resolve: (name, context, next) => next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) });
const { areaContains } = await import('../../core/sources/area.ts');
const { BC, CANADA, US } = await import('../../core/sources/areas.ts');

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/canada.mjs <cache folder>'); process.exit(2); }
const USA = process.argv.includes('--us'), box = USA ? US_BOX : BOX;
/** Whether a place is this file's to draw. */
const mine = USA ? (lon, lat) => areaContains(US, lon, lat) && !areaContains(CANADA, lon, lat) : (lon, lat) => areaContains(CANADA, lon, lat) && !areaContains(BC, lon, lat);
const listOf = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).gauges : []);
const FILE_CA = 'public/rivers/gauges.json', FILE_US = 'public/rivers/gauges-us.json', gauges = [...listOf(FILE_CA), ...(USA ? listOf(FILE_US) : [])];
const known = gauges.filter((g) => g.pct && g.area);
/** A river draining more than this (km²) does not change much along the 50 km round a gauge. */
const LARGE = 3000;
const N = 2 ** MAX_ZOOM, SIDE = N * EXTENT;
const placeOf = (x, y) => ({ lon: +((x / SIDE) * 360 - 180).toFixed(5), lat: +((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / SIDE))) * 180) / Math.PI).toFixed(5) });

// ---- the rivers, tile by tile, without their way through lakes

const FILE = join(CACHE, 'canada-lines.ndjson');
if (!existsSync(FILE)) {
  const wanted = new Set();
  for (const g of gauges) {
    if (g.prov === 'BC') continue;
    const x = ((g.lon + 180) / 360) * N, y = ((1 - Math.asinh(Math.tan((g.lat * Math.PI) / 180)) / Math.PI) / 2) * N, r = FAR_KM / ((40_075 * Math.cos((g.lat * Math.PI) / 180)) / N);
    for (let i = Math.floor(x - r); i <= x + r; i++) for (let j = Math.floor(y - r); j <= y + r; j++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) < r) wanted.add(`${i},${j}`);
  }
  let url;
  for (let back = 0; back < 21 && !url; back++) { const at = `https://build.protomaps.com/${new Date(Date.now() - back * 864e5).toISOString().slice(0, 10).replaceAll('-', '')}.pmtiles`; if ((await fetch(at, { method: 'HEAD' }).catch(() => null))?.ok) url = at; }
  const arc = await openArchive(url), corners = (x, y) => [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].map(([i, j]) => placeOf((x + i) * EXTENT, (y + j) * EXTENT));
  const plan = await planTiles(arc, { bbox: box, minZoom: MAX_ZOOM, maxZoom: MAX_ZOOM, keep: (_, x, y) => wanted.has(`${x},${y}`) && corners(x, y).some((p) => mine(p.lon, p.lat)) });
  console.error(`${url}: ${plan.length} tiles, ${mb(planBytes(plan))}`);
  if (process.argv.includes('--dry-run')) process.exit(0);
  // Tiles that lie side by side in the file come in one request.
  const at = new Map(plan.map((t) => [t.offset, t])), runs = [];
  for (const t of [...at.values()].sort((a, b) => a.offset - b.offset)) { const r = runs.at(-1); if (r && t.offset - r.end < 60_000 && t.offset + t.length - r.from < 6e6) { r.end = t.offset + t.length; r.tiles.push(t); } else runs.push({ from: t.offset, end: t.offset + t.length, tiles: [t] }); }
  const { tileIdToZxy } = await import('pmtiles'), out = [];
  let done = 0;
  await each(runs, 6, async (run) => {
    const { data } = await arc.source.getBytes(arc.header.tileDataOffset + run.from, run.end - run.from);
    for (const t of run.tiles) for (const same of plan.filter((p) => p.offset === t.offset)) {
      const [, x, y] = tileIdToZxy(same.tileId), water = new VectorTile(new PbfReader(gunzipSync(Buffer.from(data, t.offset - run.from, t.length)))).layers.water;
      if (!water) continue;
      const lines = [], lakes = [], unsure = [], grow = EXTENT / water.extent;
      for (let i = 0; i < water.length; i++) {
        const f = water.feature(i), { kind, kind_detail: more, name } = f.properties;
        if (f.type === 2 && kind === 'river') for (const part of f.loadGeometry()) for (const p of clip(part.map((q) => ({ x: q.x * grow, y: q.y * grow })), 0, EXTENT)) lines.push({ name: name ?? '', p });
        const lake = [kind, more].some((k) => k === 'lake' || k === 'reservoir');
        if (f.type === 3 && (lake || !more) && kind !== 'ocean') {
          // Rings that turn the other way are islands of the one before.
          for (const ring of f.loadGeometry()) { const r = ring.map((q) => ({ x: q.x * grow, y: q.y * grow })), turn = r.reduce((s, a, k) => s + a.x * r[(k + 1) % r.length].y - r[(k + 1) % r.length].x * a.y, 0); const to = lake ? lakes : unsure; if (turn > 0 || !to.length) to.push([r]); else to.at(-1).push(r); }
        }
      }
      if (!lines.length) continue;
      const all = [...lakes, ...unsure.filter((shape) => isLake(shape, lines.map((l) => l.p)))];
      for (const { name, p } of lines) for (const part of outside(p, all)) out.push(JSON.stringify([name, part.flatMap((q) => [Math.round(x * EXTENT + q.x), Math.round(y * EXTENT + q.y)])]));
    }
    if (++done % 50 === 0) console.error(`${done} of ${runs.length} requests, ${out.length} lines`);
  });
  writeFileSync(FILE, '');
  for (let i = 0; i < out.length; i += 5000) appendFileSync(FILE, `${out.slice(i, i + 5000).join('\n')}\n`);
}
/** The map's lines are as long as its tiles are wide, up to 40 km, past where other rivers come in: each part of about so many km is told its own land. */
const PART_KM = 3;
const lines = [];
let way = 0;
for await (const row of createInterface({ input: createReadStream(FILE) })) {
  if (!row) continue;
  const [name, flat] = JSON.parse(row), points = [];
  for (let i = 0; i < flat.length; i += 2) points.push(placeOf(flat[i], flat[i + 1]));
  const at = points[points.length >> 1];
  if (!mine(at.lon, at.lat)) continue;
  way++;
  for (const part of cutUp(points, PART_KM)) lines.push({ name, points: part, way });
}
console.error(`${lines.length} parts of ${way} lines of the map`);

// ---- how much land each drains, and the gauges it is estimated from

const { reaches, lines: pieces, net, mean, at: stands, means } = await reachSystem(CACHE, box, gauges);
if (process.argv.includes('--download')) process.exit(0);
const river = landOf(lines, reaches);
console.error(`${lines.filter((l) => !l.area).length} lines told nothing`);
const under = new Map(reachesUnder(reaches, net, lines).map((r, i) => [lines[i], r]));
{
  // How well the land agrees at the gauges, which it was not told of.
  const cells = new Map(), key = (lat, lon) => `${Math.floor(lat * 50)},${Math.floor(lon * 50)}`;
  for (const l of lines) if (l.area) for (const p of l.points) { const k = key(p.lat, p.lon); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([p, l]); }
  let at = 0, good = 0;
  const named = [];
  const off = [];
  for (const g of known) {
    if (!mine(g.lon, g.lat)) continue;
    const near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(g.lat + i / 50, g.lon + j / 50)) ?? [])).filter(([p]) => km(p, g) < 0.5).sort((a, b) => Number(b[1].name === g.name) - Number(a[1].name === g.name) || km(a[0], g) - km(b[0], g))[0];
    if (!near) continue;
    at++;
    if (near[1].name === g.name) named.push([g, near[1]]);
    const r = near[1].area / g.area;
    if (Math.abs(Math.log(r)) < 0.41) good++; else off.push(`${g.name} ${g.area} ×${r.toFixed(2)}`);
  }
  console.error(`land at ${at} gauges, ${good} within 1.5 times; not: ${off.filter((_, i) => i % Math.ceil(off.length / 25) === 0).join(', ')}`);
  // A gauge knows its own river's land. A large river's lines round it that
  // were told far less heard only the creeks beside a wide water.
  for (const [g, line] of named) {
    line.area = g.area;
    if (g.area > LARGE) for (const n of river[lines.indexOf(line)]) if (!(lines[n].area > g.area / 3)) lines[n].area = g.area;
  }
}
{
  // Each gauge's usual flow; BC's gauges have the survey's (lines.mjs).
  const path = USA ? FILE_US : FILE_CA, file = JSON.parse(readFileSync(path, 'utf8')), first = USA ? gauges.length - file.gauges.length : 0;
  file.gauges.forEach((g, i) => { if (!USA && g.prov === 'BC') return; delete g.mean; if (means.has(first + i)) g.mean = means.get(first + i); });
  writeFileSync(path, JSON.stringify(file).replaceAll('},{"id"', '},\n{"id"'));
}
const joined = new Map();
/** What a line's flow is worked out from, as lines.mjs writes it. */
function flowOf(line, at) {
  const r = under.get(line);
  if (r < 0 || !mean[r]) return {};
  if (!joined.has(r)) joined.set(r, joinedAt(net, pieces, stands, r));
  const { below, above, beside } = joined.get(r), m = Math.round((mean[r] * line.area * 100) / reaches[r][2]), wide = Math.round(wideAt(at.lat, at.lon) * 10);
  return m ? { m, ...(wide > 10 ? { x: wide } : {}), ...(below ? { d: below.gauge, dk: Math.round(below.km) } : {}), ...(above.length ? { u: above.map((g) => `${g.gauge}:${Math.round(g.km)}`).join() } : {}), ...(beside.length ? { v: beside.join() } : {}) } : {};
}
const near = new Map();
for (const g of known) { const k = `${Math.floor(g.lat / 2)},${Math.floor(g.lon / 3)}`; if (!near.has(k)) near.set(k, []); near.get(k).push(g); }
const around = (p) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => near.get(`${Math.floor(p.lat / 2) + i},${Math.floor(p.lon / 3) + j}`) ?? []));
const number = new Map(gauges.map((g, i) => [g, i]));
/** Whether a line's flow is told from the same gauges as another's, so that they can be drawn as one. */
const alike = (a, b) => ['d', 'u', 'v', 'x'].every((k) => String(a[k] ?? '').replace(/:\d+/g, '') === String(b[k] ?? '').replace(/:\d+/g, ''));
const whole = [];
for (const l of lines) {
  const flow = l.area ? flowOf(l, l.points[l.points.length >> 1]) : {}, last = whole.at(-1);
  if (last && last.way === l.way && last.area && l.area && Math.abs(Math.log(last.area / l.area)) < 0.12 && alike(last.flow, flow)) last.points.push(...l.points.slice(1)); else whole.push({ ...l, flow, points: [...l.points] });
}
const drawn = whole.flatMap(({ area, points, flow }) => {

  if (!(area >= SMALLEST[MAX_ZOOM])) return [];
  const at = points[points.length >> 1], five = neighbours(around(at), { ...at, area }, 5);
  if (!five.length || Math.min(...five.map((n) => n.km)) > FAR_KM) return [];
  return [{ props: { a: Math.round(area), ...Object.fromEntries(five.flatMap((n, k) => [[`g${k}`, number.get(n.gauge)], [`w${k}`, n.share]])), ...flow }, points }];
});
console.error(`${drawn.length} drawn, ${drawn.filter((l) => l.props.m).length} with a flow, ${drawn.filter((l) => 'd' in l.props || 'u' in l.props).length} joined to a gauge along the river`);

const rapids = USA ? rapidsOf(JSON.parse(readFileSync(new URL('rapids-us.json', import.meta.url), 'utf8'))).filter((s) => mine(s.lon, s.lat)) : [];
if (USA) console.error(`${rapids.length} rapids, ${rapids.filter((s) => s.name).length} with a name, ${rapids.filter((s) => s.cls).length} with a class`);
if (USA) await drawTiles('public/rivers/usa.pmtiles', drawn, rapids, 'public/rivers/canada.pmtiles', {
  name: 'Tempest rivers of the United States',
  description: '© OpenStreetMap contributors (ODbL), from the Protomaps base map; the land each drains from GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0, with estimated shares of nearby gauges added. Rapids: National Hydrography Dataset, US Geological Survey (public domain), and OpenStreetMap. In tiles Canada reaches into, its lines and rapids: see canada.pmtiles.',
});
else await drawTiles('public/rivers/canada.pmtiles', drawn, [], 'public/rivers/rivers.pmtiles', {
  name: 'Tempest rivers of Canada',
  description: 'Rivers outside BC: © OpenStreetMap contributors (ODbL), from the Protomaps base map; the land each drains from GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0, with estimated shares of nearby gauges added. In tiles BC reaches into, BC\'s lines and rapids: see rivers.pmtiles.',
});
