// Makes the Rivers layer's lines:
//
//   public/rivers/rivers.pmtiles the rivers of BC as lines, each with the land
//                                it drains and the gauges its size is
//                                estimated from, and the rapids on record
//
//   node --experimental-strip-types tools/rivers/lines.mjs <cache folder>
//
// Run after build.mjs, whose gauges.json it reads. A fresh cache downloads
// about 2 GB; each area's file is thrown away once its rivers are read.
// Sources, read December 30, 2026:
// - BC Freshwater Atlas: the surveyed streams, lakes and reservoirs (as
//   parquet files kept for the open fwapg project on BC's object store), and
//   its obstructions, for where rapids are; BC Geographical Names for those
//   with an official name. Open Government Licence – British Columbia.
// - GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0: how much land each river drains.
//   The tiles made here are under the same licence.
//
// A line stops where the survey's river meets a lake's shore and goes on where
// the river leaves it.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { writePmtiles, zxyToTileId } from '../../core/pmtiles/writer.ts';
import { clip, fromAlbers, joinPieces, km, neighbours, simplify, thin } from './lib.mjs';
import { BOX, cached, each, get, parquet, reachesOf } from './sources.mjs';
import { encodeTile } from './tiles.mjs';

// The app's own files name each other without their ending, as its bundler reads them.
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) });
const { areaContains } = await import('../../core/sources/area.ts');
const { BC } = await import('../../core/sources/areas.ts');

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/lines.mjs <cache folder>'); process.exit(2); }
mkdirSync(join(CACHE, 'streams'), { recursive: true });

const ATLAS = 'https://nrs.objectstore.gov.bc.ca/bchamp/fwapg';
const MIN_ZOOM = 4, MAX_ZOOM = 10, EXTENT = 4096;
/** The smallest river drawn at each zoom, by the land it drains (km²). */
const SMALLEST = { 4: 8000, 5: 3000, 6: 1200, 7: 500, 8: 200, 9: 80, 10: 30 };
/** A river further than this (km) from any gauge has no estimate and is left out. */
const FAR_KM = 160;
/** A piece's points may be this far off (tile units): under half a screen pixel, and about 6 m at the closest zoom, which is drawn larger from there on. */
const OFF = 3, OFF_CLOSEST = 1;
/** Lines run this far past a tile's side (tile units), so no gap shows. */
const PAST = 64;
/** The survey's main lines: a river's own line, and the middle of one drawn with two banks. Side channels are left out. */
const MAIN = new Set([1000, 1050, 1100, 1200, 1250]);
/** Streams with fewer springs above them than this drain less than the smallest river shown. */
const FEWEST_SPRINGS = 15;

// ---- the survey's rivers, without their way through lakes

const table = await parquet(CACHE), reaches = await reachesOf(CACHE);
const lakes = new Set(await cached(CACHE, 'lakes.json', async () => (await Promise.all(['lakes', 'manmade_waterbodies'].map((t) => table(`${ATLAS}/fwa_${t}_poly.parquet`, ['waterbody_key'])))).flat().map((r) => r.waterbody_key)));
const areas = await cached(CACHE, 'areas.json', async () => [...new Set((await table(`${ATLAS}/fwa_watershed_groups_poly.parquet`, ['watershed_group_code'])).map((r) => r.watershed_group_code))]);
/** One line of the survey: [river, from m, to m, springs above, order, points going up]. */
const streams = (await each(areas, 6, (area) => cached(CACHE, `streams/${area}.json`, async () => {
  const at = join(CACHE, `${area}.parquet`);
  if (!existsSync(at)) writeFileSync(at, await get(`${ATLAS}/fwa_stream_networks_sp/${area}.parquet`, 'bytes'));
  const rows = await table(at, ['blue_line_key', 'edge_type', 'downstream_route_measure', 'upstream_route_measure', 'stream_magnitude', 'stream_order', 'waterbody_key', 'GEOMETRY']);
  rmSync(at);
  return rows.filter((r) => r.stream_magnitude >= FEWEST_SPRINGS && MAIN.has(r.edge_type) && !lakes.has(r.waterbody_key))
    .map((r) => [r.blue_line_key, r.downstream_route_measure, r.upstream_route_measure, r.stream_magnitude, r.stream_order, (r.GEOMETRY.type === 'LineString' ? r.GEOMETRY.coordinates : r.GEOMETRY.coordinates.flat()).map(([x, y]) => fromAlbers(x, y).map((v) => +v.toFixed(5)))]);
}))).flat();
console.error(`${streams.length} lines of the survey`);

// ---- how much land each drains: GEOGLOWS's piece beside it of about the
// size its springs say, or that size itself

const gauges = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')).gauges;
const known = gauges.filter((g) => g.pct && g.area);
const cellsOf = (list, place, size) => {
  const cells = new Map(), key = (lat, lon) => `${Math.floor(lat / size)},${Math.floor(lon / size)}`;
  for (const x of list) { const k = key(...place(x)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(x); }
  return (lat, lon) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(lat + i * size, lon + j * size)) ?? []));
};
const middle = (s) => { const p = s[5][Math.floor(s[5].length / 2)]; return { lat: p[1], lon: p[0] }; };
const nearStreams = cellsOf(streams, (s) => { const m = middle(s); return [m.lat, m.lon]; }, 0.02);
/** Land for each spring (km²), told by the gauges near: the largest river within 400 m of each is the one it stands on. */
const perSpring = known.flatMap((g) => {
  const s = nearStreams(g.lat, g.lon).filter((x) => x[5].some(([lon, lat]) => km(g, { lat, lon }) < 0.4)).sort((a, b) => b[3] - a[3])[0];
  return s ? [{ lat: g.lat, lon: g.lon, land: g.area / s[3] }] : [];
});
const nearReaches = cellsOf(reaches.map(([, , area, lat, lon]) => ({ area, lat, lon })), (r) => [r.lat, r.lon], 0.05);
const landHere = new Map();
function landFor(at) {
  const key = `${at.lat.toFixed(1)},${at.lon.toFixed(1)}`;
  if (!landHere.has(key)) { const near = perSpring.map((p) => [km(p, at), p.land]).sort((a, b) => a[0] - b[0]).slice(0, 9).map((p) => p[1]).sort((a, b) => a - b); landHere.set(key, near[4]); }
  return landHere.get(key);
}
const rivers = new Map();
for (const s of streams) {
  const at = middle(s), say = s[3] * landFor(at);
  let best = null;
  for (const r of nearReaches(at.lat, at.lon)) { const off = Math.abs(Math.log(r.area / say)); if (off > 1) continue; const score = km(r, at) + 6 * off; if (!best || score < best.score) best = { score, area: r.area }; }
  if (!rivers.has(s[0])) rivers.set(s[0], []);
  rivers.get(s[0]).push([s[1], s[2], best?.area ?? say, s[5].map(([lon, lat]) => ({ lon, lat }))]);
}
// A river never drains less further down.
const lines = [];
for (const pieces of rivers.values()) {
  let most = 0;
  for (const p of pieces.sort((a, b) => b[0] - a[0])) p[2] = most = Math.max(most, p[2]);
  lines.push(...joinPieces(pieces));
}
console.error(`${perSpring.length} gauges on a river; ${lines.length} pieces of river`);
const drawn = lines.flatMap(({ area, points }) => {
  const at = points[Math.floor(points.length / 2)];
  if (area < SMALLEST[MAX_ZOOM] || !areaContains(BC, at.lon, at.lat)) return [];
  const near = neighbours(known, { ...at, area }, 5);
  if (near[0].km > FAR_KM) return [];
  return [{ props: { a: Math.round(area), ...Object.fromEntries(near.flatMap((n, k) => [[`g${k}`, gauges.indexOf(n.gauge)], [`w${k}`, n.share]])) }, points }];
});
console.error(`${drawn.length} drawn`);
{
  // How well the land agrees at the gauges.
  const off = known.flatMap((g) => { const d = drawn.filter((l) => l.points.some((p) => Math.abs(p.lat - g.lat) < 0.004 && km(p, g) < 0.4)).map((l) => l.props.a / g.area); return d.length ? [{ g, r: d.sort((a, b) => Math.abs(Math.log(a)) - Math.abs(Math.log(b)))[0] }] : []; });
  const far = off.filter((x) => Math.abs(Math.log(x.r)) > 0.4);
  console.error(`land at ${off.length} gauges, ${off.length - far.length} within 1.5 times; not: ${far.map((x) => `${x.g.name} ${x.g.area} ×${x.r.toFixed(2)}`).join(', ')}`);
}

// ---- the rapids

const rapids = await cached(CACHE, 'rapids.json', async () => {
  const at = (await get(`https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=WHSE_BASEMAPPING.FWA_OBSTRUCTIONS_SP&outputFormat=json&srsName=EPSG:4326&propertyName=GEOMETRY&CQL_FILTER=${encodeURIComponent("OBSTRUCTION_TYPE LIKE '%apid%'")}`)).features.map((f) => f.geometry.coordinates);
  const names = (await get('https://apps.gov.bc.ca/pub/bcgnws/names/search?name=*rapid*&outputFormat=json&itemsPerPage=200&outputSRS=4326')).features
    .filter((f) => f.properties.isOfficial && /^Rapid/.test(f.properties.feature.featureType ?? f.properties.featureType ?? '')).map((f) => [f.properties.name, ...f.geometry.coordinates]);
  return { at, names };
});
const spots = thin(rapids.at, rapids.names);
console.error(`${spots.length} rapids, ${spots.filter((s) => s.name).length} with a name`);

// ---- the tiles

const across = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const down = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
const tiles = [];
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
    at(x, y).rapids.push({ props: s.name ? { name: s.name } : {}, parts: [[{ x: Math.round((px - x) * EXTENT), y: Math.round((py - y) * EXTENT) }]] });
  }
  let bytes = 0;
  for (const t of held.values()) {
    const data = gzipSync(encodeTile([{ name: 'rivers', kind: 2, features: t.rivers }, { name: 'rapids', kind: 1, features: t.rapids }].filter((l) => l.features.length), EXTENT), { level: 9 });
    bytes += data.length;
    tiles.push({ tileId: zxyToTileId(z, t.x, t.y), data: new Uint8Array(data) });
  }
  console.error(`zoom ${z}: ${held.size} tiles, ${(bytes / 1e6).toFixed(2)} MB`);
}
const archive = await writePmtiles(tiles.sort((a, b) => a.tileId - b.tileId), {
  bbox: BOX, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, tileType: 1, tileCompression: 2,
  metadata: {
    name: 'Tempest BC rivers and rapids',
    description: 'Rivers: BC Freshwater Atlas, Open Government Licence - British Columbia; the land each drains from GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0, with estimated shares of nearby gauges added; this file is under CC BY-SA 4.0. Rapids: BC Freshwater Atlas and BC Geographical Names, Open Government Licence - British Columbia.',
    built: new Date().toISOString().slice(0, 10),
    vector_layers: [{ id: 'rivers', fields: { a: 'Number' }, minzoom: MIN_ZOOM, maxzoom: MAX_ZOOM }, { id: 'rapids', fields: { name: 'String' }, minzoom: MAX_ZOOM, maxzoom: MAX_ZOOM }],
  },
});
writeFileSync('public/rivers/rivers.pmtiles', archive);
console.error(`public/rivers/rivers.pmtiles: ${(archive.length / 1e6).toFixed(2)} MB, ${tiles.length} tiles`);
