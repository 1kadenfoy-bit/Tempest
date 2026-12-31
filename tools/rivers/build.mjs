// Makes the Rivers layer's list of gauges:
//
//   public/rivers/gauges.json    Canada's live river gauges with their record:
//                                how often each flow happens, month by month,
//                                and what level goes with it
//
// The lines on the map come after it, from tools/rivers/lines.mjs: they name
// their gauges by their number in this file, so a gauge keeps its number: the
// ones already in the file stay where they are, and new ones go at its end.
//
//   node --experimental-strip-types tools/rivers/build.mjs <cache folder> [--refresh]
//
// Only gauges not in the file yet are read, or all of them with --refresh. The
// cache folder keeps what was downloaded, so a second run is quick; a fresh one
// for all of Canada takes about half an hour. Sources, read December 26, 2026
// (BC) and December 31, 2026 (the rest of Canada):
// - Water Survey of Canada, daily means since 2014 (api.weather.gc.ca), Open
//   Government Licence – Canada.
// - GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0: the land upstream of each gauge.
// - BC River Forecast Centre: which gauges it forecasts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { basinPoints, fitRating, matchReach, nameOf, record } from './lib.mjs';
import { cached, each, get, reachesOf } from './sources.mjs';

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/build.mjs <cache folder>'); process.exit(2); }
mkdirSync(join(CACHE, 'daily'), { recursive: true });

const REFRESH = process.argv.includes('--refresh'), FILE = 'public/rivers/gauges.json';
const had = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')).gauges : [], numbers = new Map(had.map((g, i) => [g.id, i]));
/** The gauges of rivers shared with the United States that stand there are left out. */
const PROVINCES = new Set(['BC', 'AB', 'SK', 'MB', 'ON', 'QC', 'NB', 'NS', 'PE', 'NL', 'YT', 'NT', 'NU']);
const SINCE = '2014-01-01';
const WSC = 'https://api.weather.gc.ca/collections';

// ---- the gauges and their record

const stations = await cached(CACHE, 'stations.json', async () => (await get(`${WSC}/hydrometric-stations/items?f=json&limit=5000&REAL_TIME=1`)).features
  .filter((f) => PROVINCES.has(f.properties.PROV_TERR_STATE_LOC))
  .map((f) => ({ id: f.properties.STATION_NUMBER, prov: f.properties.PROV_TERR_STATE_LOC, name: f.properties.STATION_NAME, area: f.properties.DRAINAGE_AREA_GROSS, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })));
const forecast = new Set(await cached(CACHE, 'forecast.json', async () => (await each(stations.filter((s) => s.prov === 'BC'), 6, async (s) => ((await get(`https://bcrfc.env.gov.bc.ca/freshet/clever/${s.id}.CSV`, 'head')) ? s.id : null))).filter(Boolean)));

const gauges = (await each(stations.filter((s) => REFRESH || !numbers.has(s.id)), 6, async (s) => {
  const rows = await cached(CACHE, `daily/${s.id}.json`, async () => (await get(`${WSC}/hydrometric-daily-mean/items?f=json&STATION_NUMBER=${s.id}&datetime=${SINCE}/..&limit=10000&properties=DATE,LEVEL,DISCHARGE&skipGeometry=true&sortby=DATE`)).features
    .map(({ properties: p }) => [p.DATE, p.LEVEL, p.DISCHARGE]));
  return { ...s, ...nameOf(s.name), rec: record(rows), rate: fitRating(rows), fc: forecast.has(s.id) };
})).sort((a, b) => Number(a.prov !== 'BC') - Number(b.prov !== 'BC') || a.id.localeCompare(b.id));
console.error(`${gauges.length} gauges, ${gauges.filter((g) => g.rec).length} with a record, ${gauges.filter((g) => g.rate).length} with a level from the flow, ${gauges.filter((g) => g.fc).length} forecast`);

// ---- the rivers: how much land each drains, and what it flows into

const reaches = await reachesOf(CACHE);
const known = gauges.filter((g) => g.rec && g.area);
const upstream = new Map();
for (const r of reaches) { if (!upstream.has(r[1])) upstream.set(r[1], []); upstream.get(r[1]).push(r); }
for (const g of known) { const mine = matchReach(reaches, g); if (mine) g.basin = basinPoints(upstream, mine); }

const entry = (g) => ({ id: g.id, name: g.short, spot: g.spot, prov: g.prov, lat: +g.lat.toFixed(4), lon: +g.lon.toFixed(4), ...(g.area ? { area: Math.round(g.area) } : {}), ...(g.fc ? { fc: 1 } : {}), ...(g.rec ?? {}), ...(g.rate ? { rate: g.rate } : {}), ...(g.basin ? { basin: g.basin } : {}) });
const list = [...had];
for (const g of gauges) if (numbers.has(g.id)) list[numbers.get(g.id)] = entry(g); else list.push(entry(g));
mkdirSync('public/rivers', { recursive: true });
writeFileSync(FILE, JSON.stringify({ made: new Date().toISOString().slice(0, 10), gauges: list }).replaceAll('},{"id"', '},\n{"id"'));
await import('./averages.mjs');
