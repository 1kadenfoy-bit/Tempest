// Makes the Rivers layer's own files:
//
//   public/rivers/gauges.json    BC's live river gauges with their record: how
//                                often each flow happens, month by month, and
//                                what level goes with it
//   public/rivers/rivers.pmtiles the rivers of BC as lines, each with the land
//                                it drains and the gauges its size is
//                                estimated from, and the rapids on record
//
//   node --experimental-strip-types tools/rivers/build.mjs <cache folder>
//
// The cache folder keeps what was downloaded, so a second run is quick; a fresh
// one takes a few minutes. Sources, read December 26, 2026:
// - Water Survey of Canada, daily means since 2014 (api.weather.gc.ca), Open
//   Government Licence – Canada.
// - GEOGLOWS v2 river lines (TDX-Hydro), CC BY-SA 4.0: the tiles made here are
//   under the same licence.
// - BC Freshwater Atlas obstructions, for where rapids are, and BC Geographical
//   Names, for those with an official name: Open Government Licence – BC.
// - BC River Forecast Centre: which gauges it forecasts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { writePmtiles, zxyToTileId } from '../../core/pmtiles/writer.ts';
import { basinPoints, fitRating, matchReach, nameOf, neighbours, record, thin } from './lib.mjs';
import { encodeTile } from './tiles.mjs';

// The app's own files name each other without their ending, as its bundler reads them.
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) });
const { areaContains } = await import('../../core/sources/area.ts');
const { BC } = await import('../../core/sources/areas.ts');

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/build.mjs <cache folder>'); process.exit(2); }
mkdirSync(join(CACHE, 'daily'), { recursive: true });

const SINCE = '2014-01-01';
const WSC = 'https://api.weather.gc.ca/collections';
const GEOGLOWS = 'https://geoglows-v2.s3.amazonaws.com';
const BOX = [-139.1, 48.2, -114, 60];
const MIN_ZOOM = 4, MAX_ZOOM = 10;
/** The smallest river drawn at each zoom, by the land it drains (km²). */
const SMALLEST = { 4: 8000, 5: 3000, 6: 1200, 7: 500, 8: 200, 9: 80, 10: 30 };
/** A river further than this (km) from any gauge has no estimate and is left out. */
const FAR_KM = 160;

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : as === 'head' ? true : Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
async function cached(file, make) {
  const at = join(CACHE, file);
  if (!existsSync(at)) writeFileSync(at, JSON.stringify(await make()));
  return JSON.parse(readFileSync(at, 'utf8'));
}
async function each(list, atOnce, work) {
  const queue = [...list.entries()], out = new Array(list.length);
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) { const [k, x] = queue.shift(); out[k] = await work(x); } }));
  return out;
}

// ---- the gauges and their record

const stations = await cached('stations.json', async () => (await get(`${WSC}/hydrometric-stations/items?f=json&limit=2000&PROV_TERR_STATE_LOC=BC&REAL_TIME=1`)).features
  .map((f) => ({ id: f.properties.STATION_NUMBER, name: f.properties.STATION_NAME, area: f.properties.DRAINAGE_AREA_GROSS, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })));
const forecast = new Set(await cached('forecast.json', async () => (await each(stations, 6, async (s) => ((await get(`https://bcrfc.env.gov.bc.ca/freshet/clever/${s.id}.CSV`, 'head')) ? s.id : null))).filter(Boolean)));

const gauges = (await each(stations, 6, async (s) => {
  const rows = await cached(`daily/${s.id}.json`, async () => (await get(`${WSC}/hydrometric-daily-mean/items?f=json&STATION_NUMBER=${s.id}&datetime=${SINCE}/..&limit=10000&properties=DATE,LEVEL,DISCHARGE&skipGeometry=true&sortby=DATE`)).features
    .map(({ properties: p }) => [p.DATE, p.LEVEL, p.DISCHARGE]));
  return { ...s, ...nameOf(s.name), rec: record(rows), rate: fitRating(rows), fc: forecast.has(s.id) };
})).sort((a, b) => a.id.localeCompare(b.id));
console.error(`${gauges.length} gauges, ${gauges.filter((g) => g.rec).length} with a record, ${gauges.filter((g) => g.rate).length} with a level from the flow, ${gauges.filter((g) => g.fc).length} forecast`);

// ---- the rivers: how much land each drains, and what it flows into

const reaches = await cached('reaches.json', async () => {
  // Read only for this file, so the app does not carry it.
  const dir = join(CACHE, 'parquet');
  execFileSync('npm', ['install', '--silent', '--no-save', '--ignore-scripts', '--prefix', dir, 'hyparquet@1'], { stdio: 'inherit' });
  const { asyncBufferFromUrl, parquetReadObjects } = await import(join(dir, 'node_modules/hyparquet/src/node.js'));
  const read = async (file, columns) => parquetReadObjects({ file: await asyncBufferFromUrl({ url: `${GEOGLOWS}/tables/${file}` }), columns });
  const places = new Map();
  for (const r of await read('package-metadata-table.parquet', ['LINKNO', 'lat', 'lon'])) if (r.lon > BOX[0] - 1 && r.lon < BOX[2] + 1 && r.lat > BOX[1] - 1 && r.lat < BOX[3] + 1) places.set(Number(r.LINKNO), r);
  const out = [];
  for (const r of await read('v2-model-table.parquet', ['LINKNO', 'DSLINKNO', 'DSContArea'])) { const p = places.get(Number(r.LINKNO)); if (p) out.push([Number(r.LINKNO), Number(r.DSLINKNO), Math.round(Number(r.DSContArea) / 1e4) / 100, +p.lat.toFixed(4), +p.lon.toFixed(4)]); }
  return out;
});
const known = gauges.filter((g) => g.rec && g.area);
const mixes = new Map();
for (const [id, , area, lat, lon] of reaches) {
  if (area < SMALLEST[MAX_ZOOM] || !areaContains(BC, lon, lat)) continue;
  const near = neighbours(known, { lat, lon, area }, 5);
  if (near[0].km > FAR_KM) continue;
  mixes.set(id, { a: Math.round(area), ...Object.fromEntries(near.flatMap((n, k) => [[`g${k}`, gauges.indexOf(n.gauge)], [`w${k}`, n.share]])) });
}
console.error(`${mixes.size} pieces of river`);
const upstream = new Map();
for (const r of reaches) { if (!upstream.has(r[1])) upstream.set(r[1], []); upstream.get(r[1]).push(r); }
for (const g of known) { const mine = matchReach(reaches, g); if (mine) g.basin = basinPoints(upstream, mine); }

mkdirSync('public/rivers', { recursive: true });
writeFileSync('public/rivers/gauges.json', JSON.stringify({
  made: new Date().toISOString().slice(0, 10),
  gauges: gauges.map((g) => ({ id: g.id, name: g.short, spot: g.spot, lat: +g.lat.toFixed(4), lon: +g.lon.toFixed(4), ...(g.area ? { area: Math.round(g.area) } : {}), ...(g.fc ? { fc: 1 } : {}), ...(g.rec ?? {}), ...(g.rate ? { rate: g.rate } : {}), ...(g.basin ? { basin: g.basin } : {}) })),
}).replaceAll('},{"id"', '},\n{"id"'));
await import('./averages.mjs');

// ---- the rapids

const rapids = await cached('rapids.json', async () => {
  const at = (await get(`https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=WHSE_BASEMAPPING.FWA_OBSTRUCTIONS_SP&outputFormat=json&srsName=EPSG:4326&propertyName=GEOMETRY&CQL_FILTER=${encodeURIComponent("OBSTRUCTION_TYPE LIKE '%apid%'")}`)).features.map((f) => f.geometry.coordinates);
  const names = (await get('https://apps.gov.bc.ca/pub/bcgnws/names/search?name=*rapid*&outputFormat=json&itemsPerPage=200&outputSRS=4326')).features
    .filter((f) => f.properties.isOfficial && /^Rapid/.test(f.properties.feature.featureType ?? f.properties.featureType ?? '')).map((f) => [f.properties.name, ...f.geometry.coordinates]);
  return { at, names };
});
const spots = thin(rapids.at, rapids.names);
console.error(`${spots.length} rapids, ${spots.filter((s) => s.name).length} with a name`);

// ---- the tiles: GEOGLOWS's own, cut to these rivers

const source = new PMTiles(`${GEOGLOWS}/hydrography-global/streams.pmtiles`);
const TILES = join(CACHE, 'tiles');
mkdirSync(TILES, { recursive: true });
async function piece(z, x, y) {
  const at = join(TILES, `${z}-${x}-${y}`);
  if (!existsSync(at)) { const got = await source.getZxy(z, x, y); writeFileSync(at, got ? gzipSync(Buffer.from(got.data)) : Buffer.alloc(0)); }
  const held = readFileSync(at);
  return held.length ? gunzipSync(held) : null;
}
const column = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const row = (lat, z) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
const tiles = [];
for (let z = MIN_ZOOM; z <= MAX_ZOOM; z++) {
  const want = [];
  for (let x = column(BOX[0], z); x <= column(BOX[2], z); x++) for (let y = row(BOX[3], z); y <= row(BOX[1], z); y++) want.push([x, y]);
  let bytes = 0;
  await each(want, 16, async ([x, y]) => {
    const raw = await piece(z, x, y), pieces = new Map();
    const layer = raw && new VectorTile(new PbfReader(raw)).layers.streams;
    for (let k = 0; layer && k < layer.length; k++) {
      const f = layer.feature(k), mix = mixes.get(f.properties.riverId);
      if (!mix || mix.a < SMALLEST[z]) continue;
      pieces.set(f.properties.riverId, [...(pieces.get(f.properties.riverId) ?? []), ...f.loadGeometry()]);
    }
    const lines = [...pieces].map(([id, parts]) => ({ props: mixes.get(id), parts }));
    const extent = layer?.extent ?? 4096;
    const points = z < MAX_ZOOM ? [] : spots.flatMap((s) => {
      const px = (((s.lon + 180) / 360) * 2 ** z - x) * extent, py = (((1 - Math.asinh(Math.tan((s.lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z - y) * extent;
      return px >= 0 && py >= 0 && px < extent && py < extent ? [{ props: s.name ? { name: s.name } : {}, parts: [[{ x: Math.round(px), y: Math.round(py) }]] }] : [];
    });
    if (!lines.length && !points.length) return;
    const data = gzipSync(encodeTile([{ name: 'rivers', kind: 2, features: lines }, { name: 'rapids', kind: 1, features: points }].filter((l) => l.features.length), extent), { level: 9 });
    bytes += data.length;
    tiles.push({ tileId: zxyToTileId(z, x, y), data: new Uint8Array(data) });
  });
  console.error(`zoom ${z}: ${want.length} pieces asked, ${(bytes / 1e6).toFixed(2)} MB`);
}
const archive = await writePmtiles(tiles.sort((a, b) => a.tileId - b.tileId), {
  bbox: BOX, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, tileType: 1, tileCompression: 2,
  metadata: {
    name: 'Tempest BC rivers and rapids',
    description: 'Rivers: GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0, cut to BC with estimated shares of nearby gauges added; this file is under the same licence. Rapids: BC Freshwater Atlas and BC Geographical Names, Open Government Licence - British Columbia.',
    built: new Date().toISOString().slice(0, 10),
    vector_layers: [{ id: 'rivers', fields: { a: 'Number' }, minzoom: MIN_ZOOM, maxzoom: MAX_ZOOM }, { id: 'rapids', fields: { name: 'String' }, minzoom: MAX_ZOOM, maxzoom: MAX_ZOOM }],
  },
});
writeFileSync('public/rivers/rivers.pmtiles', archive);
console.error(`public/rivers/rivers.pmtiles: ${(archive.length / 1e6).toFixed(2)} MB, ${tiles.length} tiles`);
