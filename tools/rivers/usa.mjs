// Makes the Rivers layer's list of gauges in the United States:
//
//   public/rivers/gauges-us.json  the live gauges that measure flow, with their
//                                 record, as gauges.json has Canada's
//
//   node --experimental-strip-types tools/rivers/usa.mjs <cache folder>
//
// The lines come after it, from canada.mjs with --us. A line names its gauges
// by number, and the US list follows Canada's, so `after` holds how many
// Canada has: with more there, or another list here, make the lines again. The
// cache folder keeps what was downloaded; a fresh one takes some two hours,
// as the Survey answers only so many requests an hour.
// Sources, read December 31, 2026:
// - US Geological Survey, Water Data for the Nation (api.waterdata.usgs.gov),
//   public domain: daily means since 2014, each month's average over all years,
//   and level and flow at one hour every other week of the past four years. Asked for
//   the whole country at once, five days to a request.
// - National Weather Service (api.water.noaa.gov), public domain: which gauges
//   it forecasts.
// - GEOGLOWS v2 (TDX-Hydro), CC BY-SA 4.0: the land upstream of each gauge.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { basinPoints, fitRating, matchReach, monthsOf, nameOfUs, record } from './lib.mjs';
import { cached, each, get, reachesOf, US_BOX } from './sources.mjs';

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/usa.mjs <cache folder>'); process.exit(2); }
mkdirSync(join(CACHE, 'days'), { recursive: true });
mkdirSync(join(CACHE, 'weeks'), { recursive: true });
const OGC = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections', DAY = 864e5, FOOT = 0.3048, CUBIC_FOOT = FOOT ** 3;
const date = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const idOf = (p) => String(p.monitoring_location_id).replace('USGS-', ''), number = (v) => (v === null || v === '' || !Number.isFinite(+v) ? null : +v);

// ---- what is downloaded

export const STATES = { AL: ['01', 'Alabama'], AK: ['02', 'Alaska'], AZ: ['04', 'Arizona'], AR: ['05', 'Arkansas'], CA: ['06', 'California'], CO: ['08', 'Colorado'], CT: ['09', 'Connecticut'], DE: ['10', 'Delaware'], DC: ['11', 'District of Columbia'], FL: ['12', 'Florida'], GA: ['13', 'Georgia'], HI: ['15', 'Hawaii'], ID: ['16', 'Idaho'], IL: ['17', 'Illinois'], IN: ['18', 'Indiana'], IA: ['19', 'Iowa'], KS: ['20', 'Kansas'], KY: ['21', 'Kentucky'], LA: ['22', 'Louisiana'], ME: ['23', 'Maine'], MD: ['24', 'Maryland'], MA: ['25', 'Massachusetts'], MI: ['26', 'Michigan'], MN: ['27', 'Minnesota'], MS: ['28', 'Mississippi'], MO: ['29', 'Missouri'], MT: ['30', 'Montana'], NE: ['31', 'Nebraska'], NV: ['32', 'Nevada'], NH: ['33', 'New Hampshire'], NJ: ['34', 'New Jersey'], NM: ['35', 'New Mexico'], NY: ['36', 'New York'], NC: ['37', 'North Carolina'], ND: ['38', 'North Dakota'], OH: ['39', 'Ohio'], OK: ['40', 'Oklahoma'], OR: ['41', 'Oregon'], PA: ['42', 'Pennsylvania'], RI: ['44', 'Rhode Island'], SC: ['45', 'South Carolina'], SD: ['46', 'South Dakota'], TN: ['47', 'Tennessee'], TX: ['48', 'Texas'], UT: ['49', 'Utah'], VT: ['50', 'Vermont'], VA: ['51', 'Virginia'], WA: ['53', 'Washington'], WV: ['54', 'West Virginia'], WI: ['55', 'Wisconsin'], WY: ['56', 'Wyoming'] };
const rowsOf = async (url) => { const got = await get(url), left = got.links?.some((l) => l.rel === 'next'); if (left) throw new Error(`more than one page: ${url}`); return got.features; };

/** Gauges that sent a flow in the past two days. */
const live = new Set(await cached(CACHE, 'live.json', async () => [...new Set((await rowsOf(`${OGC}/latest-continuous/items?f=json&parameter_code=00060&time=${new Date(Date.now() - 2 * DAY).toISOString().slice(0, 19)}Z/..&limit=50000&properties=monitoring_location_id&skipGeometry=true`)).map((f) => idOf(f.properties)))]));
const sites = await cached(CACHE, 'sites.json', async () => (await each(Object.entries(STATES), 3, async ([prov, [, name]]) => (await rowsOf(`${OGC}/monitoring-locations/items?f=json&site_type_code=ST&agency_code=USGS&state_name=${encodeURIComponent(name)}&limit=50000&properties=monitoring_location_number,monitoring_location_name,drainage_area`))
  .filter((f) => live.has(f.properties.monitoring_location_number) && f.geometry)
  .map((f) => ({ id: f.properties.monitoring_location_number, prov, name: f.properties.monitoring_location_name, area: number(f.properties.drainage_area) * 2.589988, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })))).flat());
const at = new Map(sites.map((s, i) => [s.id, i]));
console.error(`${live.size} gauges send a flow, ${sites.length} on rivers in the states`);

/** One file a request: { id: value or values }. */
const SPAN = 5, FIRST = Date.UTC(2014, 0, 1) / DAY, LAST = Math.floor(Date.UTC(2026, 11, 26) / DAY), blocks = [];
for (let d = FIRST; d <= LAST; d += SPAN) blocks.push(d);
let done = 0;
const daily = each(blocks, 2, async (d) => {
  await cached(CACHE, `days/${d}.json`, async () => {
    const out = {};
    for (const { properties: p } of await rowsOf(`${OGC}/daily/items?f=json&parameter_code=00060&statistic_id=00003&time=${date(d)}/${date(Math.min(LAST, d + SPAN - 1))}&limit=50000&properties=monitoring_location_id,time,value&skipGeometry=true`)) {
      const id = idOf(p), v = number(p.value);
      if (at.has(id) && v !== null) (out[id] ??= Array(SPAN).fill(null))[Date.parse(p.time.slice(0, 10)) / DAY - d] = +(v * CUBIC_FOOT).toPrecision(4);
    }
    return out;
  });
  if (++done % 50 === 0) console.error(`${done} of ${blocks.length} blocks of days`);
});
const weeks = Array.from({ length: 106 }, (_, k) => LAST - 1 - 14 * k);
const weekly = each(weeks.flatMap((d) => [['00060', d], ['00065', d]]), 3, ([what, d]) => cached(CACHE, `weeks/${d}-${what}.json`, async () => Object.fromEntries((await rowsOf(`${OGC}/continuous/items?f=json&parameter_code=${what}&time=${date(d)}T18:00:00Z&limit=50000&properties=monitoring_location_id,value&skipGeometry=true`)).filter((f) => at.has(idOf(f.properties)) && number(f.properties.value) !== null).map((f) => [idOf(f.properties), +(f.properties.value * (what === '00060' ? CUBIC_FOOT : FOOT)).toPrecision(5)]))));
const averages = cached(CACHE, 'averages.json', async () => {
  const out = {};
  await each(Object.values(STATES), 2, async ([code]) => {
    for (let next = ''; next !== null; ) {
      const got = await get(`https://api.waterdata.usgs.gov/statistics/v0/observationNormals?state_code=US:${code}&parameter_code=00060&normal_type=MOY&computation_type=arithmetic_mean&page_size=1000${next && `&next_token=${encodeURIComponent(next)}`}`);
      for (const { properties: p } of got.features) if (at.has(idOf(p))) for (const d of p.data) if (d.parent_statistic_id === '00003') for (const v of d.values) if (v.time_of_year_type === 'month_of_year') (out[idOf(p)] ??= []).push([Number(v.time_of_year), number(v.value), v.sample_count]);
      next = got.next ?? null;
    }
  });
  return out;
});
const forecast = cached(CACHE, 'forecast-us.json', async () => {
  // The service's list has no USGS numbers: the gauges it forecasts are asked for one by one.
  const boxes = [[-180, 50, -129, 72], [-161, 18, -154, 23]], found = new Map();
  for (let lon = -125; lon < -66; lon += 5) for (let lat = 24; lat < 50; lat += 5) boxes.push([lon, lat, lon + 5, lat + 5]);
  await each(boxes, 3, async ([w, s, e, n]) => { for (const g of (await get(`https://api.water.noaa.gov/nwps/v1/gauges?bbox.xmin=${w}&bbox.ymin=${s}&bbox.xmax=${e}&bbox.ymax=${n}&srid=EPSG_4326`))?.gauges ?? []) found.set(g.lid, g); });
  const all = [...found.values()].filter((g) => g.pedts?.forecast && !['not_defined', 'out_of_service'].includes(g.status?.forecast?.floodCategory));
  console.error(`${found.size} places of the Weather Service, ${all.length} may be forecast`);
  return Object.fromEntries((await each(all, 4, async (g) => { const one = await get(`https://api.water.noaa.gov/nwps/v1/gauges/${g.lid}`); return one?.usgsId && at.has(one.usgsId) ? [one.usgsId, g.lid] : null; })).filter(Boolean));
});
const [, , avg, lids] = await Promise.all([daily, weekly, averages, forecast]);
console.error(`downloaded: ${Object.keys(avg).length} with averages, ${Object.keys(lids).length} forecast`);
if (process.argv.includes('--download')) process.exit(0);

// ---- each gauge's record, from all that

const read = (folder, name) => JSON.parse(readFileSync(join(CACHE, folder, `${name}.json`), 'utf8'));
const days = new Map(sites.map((s) => [s.id, []])), levels = new Map(sites.map((s) => [s.id, []]));
for (const d of blocks) for (const [id, values] of Object.entries(read('days', d))) values.forEach((v, i) => { if (v !== null) days.get(id).push([date(d + i), null, v]); });
for (const d of [...weeks].reverse()) {
  const flow = read('weeks', `${d}-00060`), level = read('weeks', `${d}-00065`);
  for (const id in flow) if (level[id] !== undefined) levels.get(id).push([date(d), level[id], flow[id]]);
}
/** Of the 106 weeks asked for, as many as tell a level from a flow. */
const FEWEST_WEEKS = 60;

const reaches = await reachesOf(CACHE, US_BOX), upstream = new Map(), rows = new Map();
for (const r of reaches) {
  if (!upstream.has(r[1])) upstream.set(r[1], []);
  upstream.get(r[1]).push(r);
  // By tenths of a degree, so a gauge looks only at the reaches about it.
  const k = Math.floor(r[3] * 10);
  if (!rows.has(k)) rows.set(k, []);
  rows.get(k).push(r);
}
const gauges = sites.sort((a, b) => a.id.localeCompare(b.id)).map((s) => {
  const { short, spot } = nameOfUs(s.name), rec = record(days.get(s.id)), rate = fitRating(levels.get(s.id), FEWEST_WEEKS), area = Math.round(s.area), k = Math.floor(s.lat * 10);
  const mine = rec && area ? matchReach([-2, -1, 0, 1, 2].flatMap((i) => rows.get(k + i) ?? []), s) : null;
  return {
    id: s.id, name: short, spot, prov: s.prov, lat: +s.lat.toFixed(4), lon: +s.lon.toFixed(4),
    ...(area ? { area } : {}), ...(lids[s.id] ? { fc: 1, lid: lids[s.id] } : {}), ...(rec ?? {}), ...(rate ? { rate } : {}),
    ...(mine ? { basin: basinPoints(upstream, mine) } : {}), ...(monthsOf(avg[s.id], CUBIC_FOOT) ?? {}),
  };
});
console.error(`${gauges.length} gauges, ${gauges.filter((g) => g.pct).length} with a record, ${gauges.filter((g) => g.rate).length} with a level from the flow, ${gauges.filter((g) => g.basin).length} on a known reach, ${gauges.filter((g) => g.avg).length} with averages, ${gauges.filter((g) => g.fc).length} forecast`);
const after = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')).gauges.length;
writeFileSync('public/rivers/gauges-us.json', JSON.stringify({ made: new Date().toISOString().slice(0, 10), after, gauges }).replaceAll('},{"id"', '},\n{"id"'));
