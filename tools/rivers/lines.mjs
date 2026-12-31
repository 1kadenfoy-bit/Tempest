// Makes the Rivers layer's lines in BC (canada.mjs makes the rest of Canada's):
//
//   public/rivers/rivers.pmtiles the rivers of BC as lines, each with the land
//                                it drains and the gauges its size is
//                                estimated from, and the rapids on record
//
//   node --experimental-strip-types tools/rivers/lines.mjs <cache folder>
//
// Run after build.mjs, whose gauges.json it reads, and writes each gauge's usual
// flow into. A fresh cache downloads about 2.3 GB, in about 5 minutes; each
// area's file is thrown away once its rivers are read. Sources, read December
// 30 and 31, 2026:
// - BC Freshwater Atlas: the surveyed streams, lakes, reservoirs and pieces of
//   land (as parquet files kept for the open fwapg project on BC's object
//   store), and its obstructions, for where rapids are; BC Geographical Names
//   for those with an official name. Open Government Licence – British Columbia.
// - GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0: how much water the land yields.
//   The tiles made here are under the same licence.
//
// A line stops where the survey's river meets a lake's shore and goes on where
// the river leaves it.
//
// A line carries: a, the land it drains (km²); g0 to g4 and w0 to w4, the
// gauges nearby and their shares; and what its flow is worked out from
// (core/rivers/flow.ts): m, the flow its land would usually yield (hundredths
// of m³/s); d and dk, the gauge below and how far (km); u, the gauges above as
// "number:km"; v, the gauges on the other branches.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { drawTiles, FAR_KM, MAX_ZOOM, SMALLEST } from './draw.mjs';
import { joinPieces, km, neighbours, thin } from './lib.mjs';
import { joinedAt } from './net.mjs';
import { cached, get } from './sources.mjs';
import { riverSystem } from './system.mjs';

// The app's own files name each other without their ending, as its bundler reads them.
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) });
const { areaContains } = await import('../../core/sources/area.ts');
const { BC } = await import('../../core/sources/areas.ts');

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/lines.mjs <cache folder>'); process.exit(2); }
mkdirSync(CACHE, { recursive: true });

/** The survey's main lines: a river's own line, and the middle of one drawn with two banks. Side channels are left out. */
const MAIN = new Set([1000, 1050, 1100, 1200, 1250]);

const FILE = 'public/rivers/gauges.json', file = JSON.parse(readFileSync(FILE, 'utf8')), { gauges } = file;
const known = gauges.filter((g) => g.pct && g.area && g.prov === 'BC');
const { lines: survey, net, area, mean, at } = await riverSystem(CACHE, gauges);
console.error(`${survey.length} lines of the survey, ${at.size} gauges on them`);
for (const g of gauges) delete g.mean;
for (const [i, g] of at) gauges[g].mean = +mean[i].toPrecision(4);
writeFileSync(FILE, JSON.stringify(file).replaceAll('},{"id"', '},\n{"id"'));

// ---- the rivers, without their way through lakes

const rivers = new Map();
survey.forEach((l, i) => {
  if (!MAIN.has(l.edge) || l.lake || l.dam) return;
  if (!rivers.has(l.river)) rivers.set(l.river, []);
  rivers.get(l.river).push([l.from, l.to, area[i], l.points.map(([lon, lat]) => ({ lon, lat })), i, at.has(i)]);
});
const lines = [...rivers.values()].flatMap((pieces) => joinPieces(pieces));
console.error(`${lines.length} pieces of river`);
const drawn = lines.flatMap(({ area, points, lines: mine }) => {
  const mid = points[Math.floor(points.length / 2)];
  if (area < SMALLEST[MAX_ZOOM] || !areaContains(BC, mid.lon, mid.lat)) return [];
  const near = neighbours(known, { ...mid, area }, 5);
  if (near[0].km > FAR_KM) return [];
  const line = mine[mine.length >> 1], { below, above, beside } = joinedAt(net, survey, at, line);
  const flow = { m: Math.round(mean[line] * 100), ...(below ? { d: below.gauge, dk: Math.round(below.km) } : {}), ...(above.length ? { u: above.map((g) => `${g.gauge}:${Math.round(g.km)}`).join() } : {}), ...(beside.length ? { v: beside.join() } : {}) };
  return [{ props: { a: Math.round(area), ...Object.fromEntries(near.flatMap((n, k) => [[`g${k}`, gauges.indexOf(n.gauge)], [`w${k}`, n.share]])), ...flow }, points }];
});
console.error(`${drawn.filter((l) => 'd' in l.props || 'u' in l.props).length} pieces joined to a gauge along the river`);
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

await drawTiles('public/rivers/rivers.pmtiles', drawn, spots, null, {
  name: 'Tempest BC rivers and rapids',
  description: 'Rivers: BC Freshwater Atlas, Open Government Licence - British Columbia; the flow the land yields from GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0, with the gauges it is estimated from added; this file is under CC BY-SA 4.0. Rapids: BC Freshwater Atlas and BC Geographical Names, Open Government Licence - British Columbia.',
});
