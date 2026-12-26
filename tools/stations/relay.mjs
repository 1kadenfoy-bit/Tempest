// The station helper: copies readings from networks a web page may not read
// (they send no CORS header) into small files it can. Run on a schedule by
// .github/workflows/stations.yml, which puts the files on the branch
// "station-data"; the app reads them from raw.githubusercontent.com, which
// answers any page (adapters/station-relay/relay.ts). No server, no key.
//
//   node tools/stations/relay.mjs <folder>
//
// The folder holds the last run's files (or nothing): new readings are added
// to them, so only new reports are asked for. Writes:
//   index.json          when it ran, the cells there are, each source's state
//   cells/<w>_<s>.json  stations in that 5° cell with their past 50 hours
//   latest/<w>_<s>.json  North America's other stations (US airports, industry
//                       networks and people's home stations), newest reading
//                       only: the app asks the US National Weather Service for
//                       one's past when it is opened
//   us/<w>_<s>.json     the US station lists (asked for once a week); their
//                       readings the app asks for itself
//   places.json         where the world's reporting stations stand, for the
//                       helper's own next runs (asked for once a month)
//
// A source that fails keeps its last readings, which age and then go; the
// error is in index.json. Nothing is estimated: values out of an instrument's
// range are left out, and units are converted.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join as pathJoin } from 'node:path';
import * as lib from './lib.mjs';
import * as sea from './sea.mjs';
import * as world from './world.mjs';
import { openNetcdf } from './netcdf.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/stations/relay.mjs <folder>'); process.exit(2); }

const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const AGENT = 'tempest-station-relay';

/** ECCC Datamart partner folders → the app's source id (adapters/station-relay/relay.ts). */
const PARTNERS = {
  'bc-env-snow': 'bc-snow',
  'bc-hydro': 'bc-hydro',
  'bc-tran': 'bc-highways',
  'bc-RioTinto': 'bc-other',
  'bc-crd': 'bc-other',
  'ab-firewx': 'alberta',
  ab_agriculture: 'alberta',
  // Kaden, Dec 22, 2026: "there are many I am still missing", from Ontario.
  'on-mto': 'on-highways',
  'on-trca': 'on-conservation',
  on_water: 'on-conservation',
  mb_agriculture: 'manitoba',
  'mb-firewx': 'manitoba',
  'nb-rwin': 'atlantic',
  'ns-rwin': 'atlantic',
  'pe-rwin': 'atlantic',
  'nb-firewx': 'atlantic',
  'nl-water': 'atlantic',
  'bc-mvrd': 'bc-other',
  'bc-env-aq': 'bc-other',
  'bc-forestry': 'bc-fire',
  // Kaden, Dec 22, 2026: "I want all of Canada's cameras and weather stations". The rest of the Datamart's partners.
  'on-firewx': 'on-fire',
  'on-grca': 'on-conservation',
  'sk-forestry': 'saskatchewan',
  'yt-firewx': 'north',
  'yt-avalanche': 'north',
  'nt-forestry': 'north',
  'nt-water': 'north',
  'pc-firewx': 'parks-canada',
  'dnd-ccg-lighthouse': 'lighthouses',
  'bc-agriculture': 'bc-other',
  'ns-firewx': 'atlantic',
  'nl-firewx': 'atlantic',
  'qc-pom': 'montreal-port',
};
/** Folders whose precipitation is left out: Haines Pass' gauge shakes in the wind (about 40 mm an hour for hours, its total going up and down, Dec 22, 2026). */
const NO_RAIN = new Set(['yt-avalanche']);
/** Newest hourly reports read per station and run: a first run or a gap fills over the next hours, without asking for a whole day. */
const MAX_FILES = 3;
/**
 * The Datamart answers GitHub's machines slowly (about 5 files a second, Dec
 * 22, 2026) and its partners report once an hour, 20 to 50 minutes late: it is
 * asked once an hour, by the run in the half hour's second half, or when the
 * last time is over 70 minutes ago. What a run has not read by the deadline
 * waits for the next.
 */
const PARTNERS_EVERY = 70 * 60_000;
/** Read once an hour too: a large file, and one request per station. */
const HOURLY = new Set([...Object.keys(PARTNERS), 'hydro-quebec', 'meteoswiss']);
/** Buoys and coast stations whose past days are asked for in one run. */
const PAST_A_RUN = 250;
const DEADLINE = NOW + 20 * 60_000;
/** Heights of Italian stations asked for in one run. */
const HEIGHTS_A_RUN = 150;
let datamartDown = null;

async function get(url, as = 'text', wait = as === 'gz-bytes' ? 180_000 : 30_000) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(wait) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : as === 'gz' ? gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8') : as === 'gz-bytes' ? gunzipSync(Buffer.from(await res.arrayBuffer())) : as === 'latin1' ? Buffer.from(await res.arrayBuffer()).toString('latin1') : await res.text();
    } catch (e) {
      if (attempt >= 3) throw new Error(`${url}: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
const must = async (url, as, wait) => {
  const r = await get(url, as, wait);
  if (r === null) throw new Error(`${url}: not there`);
  return r;
};

/** Runs `work` over a list, a few at a time. */
async function each(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await work(queue.shift()); }));
}

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const cellDir = pathJoin(OUT, 'cells'), usDir = pathJoin(OUT, 'us'), latestDir = pathJoin(OUT, 'latest');
const held = existsSync(cellDir) ? readdirSync(cellDir).flatMap((f) => lib.fromCell(readJson(pathJoin(cellDir, f)))) : [];
const heldLatest = existsSync(latestDir) ? readdirSync(latestDir).flatMap((f) => readJson(pathJoin(latestDir, f)).stations) : [];
const before = existsSync(pathJoin(OUT, 'index.json')) ? readJson(pathJoin(OUT, 'index.json')) : {};
/** The newest reading held from a source, in ms: what came after it is asked for. */
const newestOf = (src) => held.reduce((m, e) => (e.station.src === src ? Math.max(m, e.rows.at(-1)[0] * 60_000) : m), 0);
/** The last full hours not held yet, at most `max`, the newest being the one `lateMin` minutes ago. */
const hoursSince = (src, lateMin, max) => {
  const last = Math.floor((NOW - lateMin * 60_000) / HOUR) * HOUR, after = newestOf(src);
  return Array.from({ length: max }, (_, i) => last - (max - 1 - i) * HOUR).filter((h) => h > after);
};
const newestHeld = new Map(held.map((e) => [`${e.station.src}:${e.station.path ?? e.station.id}`, e.rows.at(-1)[0]]));

/**
 * One partner folder: today's, and yesterday's in the first hours of the UTC
 * day, when its last reports still arrive, or while today's is not there yet
 * (Alberta's fire lookouts report around midday, so theirs starts late).
 */
async function partner(folder, src) {
  const day = (t) => new Date(t).toISOString().slice(0, 10).replaceAll('-', '');
  const root = (d) => `https://dd.weather.gc.ca/${d}/WXO-DD/observations/swob-ml/partners/${folder}/${d}/`;
  if (datamartDown) throw datamartDown;
  // One folder that cannot be reached speaks for the rest: no waiting out each.
  const ask = (d) => get(root(d)).catch((e) => { throw (datamartDown = e); });
  const today = day(NOW), yesterday = day(NOW - DAY);
  const pages = new Map([[today, await ask(today)]]);
  if (pages.get(today) === null || new Date(NOW).getUTCHours() < 2) pages.set(yesterday, await ask(yesterday));
  const out = [];
  let failed = 0, asked = 0, late = 0;
  for (const [d, html] of pages) {
    if (html === null) continue;
    await each(lib.listing(html), 8, async (name) => {
      const path = `${folder}/${name}`;
      if (Date.now() > DEADLINE) { late++; return; }
      try {
        asked++;
        const files = lib.listing((await get(`${root(d)}${name}/`)) ?? '');
        for (const file of lib.wantedFiles(files, newestHeld.get(`${src}:${path}`) ?? 0, MAX_FILES)) {
          const xml = await get(`${root(d)}${name}/${file}`);
          const r = xml === null ? null : lib.parseSwob(xml, src);
          if (r?.row && NO_RAIN.has(folder)) r.row[5] = null;
          if (r?.row) out.push({ station: { ...r.station, path }, rows: [r.row] });
        }
      } catch { failed++; }
    });
  }
  if (late) console.log(folder, `${late} stations left for the next run`);
  if (!asked && late) throw new Error(`${folder}: no time left`);
  if (!asked) throw new Error(`${folder}: no stations listed`);
  if (failed > asked / 2) throw new Error(`${folder}: ${failed} of ${asked} stations failed`);
  return out;
}

const jobs = {
  ...Object.fromEntries(Object.entries(PARTNERS).map(([folder, src]) => [folder, () => partner(folder, src)])),
  slf: async () => {
    const api = 'https://measurement-api.slf.ch/public/api/imis';
    return lib.parseSlf(await must(`${api}/stations`, 'json'), await must(`${api}/measurements`, 'json'), 'slf');
  },
  // Quebec's climate stations, the past day in one file, renewed 20 minutes after every hour.
  rscq: async () => lib.parseRscq(await must('https://stqc380donopppdtce01.blob.core.windows.net/donnees-ouvertes/Climat/Observations/Recentes/Horaire/CSV/Horaire_GROUPER_24h.csv'), 'quebec', NOW),
  airports: async () => {
    const cache = 'https://aviationweather.gov/data/cache';
    const names = new Map((await must(`${cache}/stations.cache.json.gz`, 'gz').then(JSON.parse)).filter((s) => s.icaoId).map((s) => [s.icaoId, s.site]));
    const csv = await must(`${cache}/metars.cache.csv.gz`, 'gz');
    freshLatest.push(...lib.parseMetars(csv, names, 'airports', lib.usAirport).map((e) => ({ station: { ...e.station, by: 'Airport' }, row: e.rows[0] })));
    return lib.parseMetars(csv, names, 'airports');
  },
  // NOAA's hourly file of every mesonet it may pass on (about 33 MB): this hour's once it has filled for a while, else the last one's.
  madis: async () => {
    const hour = new Date(NOW).getUTCMinutes() >= 25 ? NOW : NOW - 3_600_000;
    const stamp = new Date(hour).toISOString().slice(0, 13).replaceAll('-', '').replace('T', '_');
    const got = lib.parseMadis(openNetcdf(await must(`https://madis-data.ncep.noaa.gov/madisPublic1/data/LDAD/mesonet/netCDF/${stamp}00.gz`, 'gz-bytes')));
    freshLatest.push(...got);
    return got.map((e) => ({ station: e.station, rows: [e.row], latestOnly: true }));
  },
  // Buoys, platforms and coast stations: every one's newest reading in one file, and for one not held yet its past days.
  ndbc: async () => {
    const root = 'https://www.ndbc.noaa.gov';
    const got = sea.parseNewest(await must(`${root}/data/latest_obs/latest_obs.txt`), sea.parseSeaStations(await must(`${root}/activestations.xml`)));
    const asked = new Set(held.filter((e) => e.station.asked).map((e) => `${e.station.src}:${e.station.id}`));
    for (const { station: s } of got) if (asked.has(`${s.src}:${s.id}`)) s.asked = true;
    await each(sea.unasked(got).slice(0, PAST_A_RUN), 4, async (e) => {
      try { e.rows.push(...sea.parsePast((await get(`${root}/data/5day2/${e.station.id}_5day.txt`)) ?? '', NOW, lib.KEEP_H)); e.station.asked = true; } catch { /* next run */ }
    });
    return got;
  },
  japan: async () => {
    const root = 'https://www.jma.go.jp/bosai/amedas';
    const table = await must(`${root}/const/amedastable.json`, 'json');
    const out = [];
    for (const h of hoursSince('japan', 10, MAX_FILES)) out.push(...world.parseJma(table, await must(`${root}/data/map/${world.jmaStamp(h)}.json`, 'json'), h, 'japan'));
    return out;
  },
  meteoswiss: async () => {
    const root = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn';
    const stations = world.parseSwissStations(await must(`${root}/ogd-smn_meta_stations.csv`, 'latin1'));
    const out = [];
    let failed = 0;
    await each(stations, 6, async (s) => {
      const id = s.id.toLowerCase();
      try {
        const csv = await get(`${root}/${id}/ogd-smn_${id}_h_now.csv`);
        if (csv) out.push(...world.parseSwissHours(csv, s, 'meteoswiss'));
      } catch { failed++; }
    });
    if (failed > stations.length / 2) throw new Error(`Swiss stations: ${failed} of ${stations.length} failed`);
    return out;
  },
  tyrol: async () => world.parseTyrol(await must('https://static.avalanche.report/weather_stations/stations.geojson', 'json'), 'tyrol'),
  // The file named for each full hour holds every station's reports of that hour.
  dwd: async () => {
    const root = 'https://opendata.dwd.de/weather/weather_reports/synoptic/germany/geojson/';
    const names = lib.listing(await must(root));
    const out = [];
    for (const h of hoursSince('dwd', 10, MAX_FILES)) {
      const stamp = new Date(h).toISOString().slice(0, 13).replace(/[-T]/g, '');
      for (const name of names.filter((n) => new RegExp(`_${stamp}0[0-4]\\d\\d_.*\\.geojson\\.gz$`).test(n))) out.push(...world.parseDwd(JSON.parse(await must(root + encodeURIComponent(name), 'gz')), 'dwd'));
    }
    return out;
  },
  arso: async () => world.parseSlovenia(await must('https://meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observationAms_si_latest.xml'), 'arso'),
  // Italy's networks and MeteoNetwork's home stations, at the last full hour; the hour's second run picks up what came late.
  italy: async () => {
    const hour = Math.floor((NOW - 15 * 60_000) / HOUR) * HOUR;
    const time = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    const ask = (q, more = '') => must(`https://meteohub.agenziaitaliameteo.it/api/observations?q=${encodeURIComponent(`${q};license:CCBY_COMPLIANT`)}${more}`, 'json', 120_000);
    const now = await ask(`reftime:=${time(hour)};product:B12101 or B13003 or B13013 or B11001 or B11002 or B11041`);
    const rain = await ask(`reftime:>${time(hour - HOUR)},<=${time(hour)};product:B13011`);
    const heights = new Map(held.filter((e) => e.station.src === 'italy' && e.station.asked).map((e) => [e.station.id, e.station.elev]));
    const got = world.parseItaly(now, rain, hour, 'italy', 'italy-home', heights);
    // A height takes a request of its own: some each run, the Alps first, until all are known.
    const unknown = got.filter((e) => e.station.src === 'italy' && !e.station.asked)
      .sort((a, b) => (b.station.lat > 45) - (a.station.lat > 45) || Math.random() - 0.5).slice(0, HEIGHTS_A_RUN);
    await each(unknown, 4, async ({ station: s }) => {
      try { s.elev = world.italyHeight(await ask(`reftime:=${time(hour)}`, `&lat=${s.lat}&lon=${s.lon}&networks=${s.id.split(':')[0]}&stationDetails=true`)); s.asked = true; } catch { /* next run */ }
    });
    return got;
  },
  'hydro-quebec': async () => world.parseHydroQuebec(await must('https://www.hydroquebec.com/data/documents-donnees/donnees-ouvertes/json/Donnees_VUE_STATIONS_ET_TARAGES.json', 'json', 180_000), 'hydro-quebec', NOW, lib.KEEP_H),
  // The world's hourly reports: the gateway keeps a day of them in about 300 files, a new one every 5 minutes.
  synop: async () => {
    const root = 'https://tgftp.nws.noaa.gov/SL.us008001/DF.an/DC.sflnd/DS.synop/';
    if (!places || NOW - Date.parse(places.at) > 30 * DAY) {
      const [isd, nsd] = await Promise.all([must('https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv', 'text', 120_000), must('https://tgftp.nws.noaa.gov/data/nsd_bbsss.txt')]);
      places = { at: new Date(NOW).toISOString(), stations: world.parsePlaces(isd, nsd, NOW) };
    }
    const from = Math.max(NOW - 7 * HOUR, before.sources?.synop?.at ? Date.parse(before.sources.synop.at) - 10 * 60_000 : 0);
    const files = [...(await must(root)).matchAll(/href="(sn\.\d+\.txt)".*?(\d\d-\w{3}-\d{4} \d\d:\d\d)/g)].filter(([, , at]) => Date.parse(`${at} UTC`) >= from).map((m) => m[1]);
    const out = [];
    await each(files, 4, async (name) => { out.push(...world.parseSynop((await get(root + name, 'latin1')) ?? '', places.stations, 'synop', NOW)); });
    return out;
  },
};

const placesFile = pathJoin(OUT, 'places.json');
let places = existsSync(placesFile) ? readJson(placesFile) : null;

const sources = {};
const fresh = [], freshLatest = [];
// One folder of the Datamart at a time, the other two beside it.
const run = async (name) => {
  const t = Date.now();
  try {
    const got = await jobs[name]();
    fresh.push(...got.filter((e) => !e.latestOnly));
    sources[name] = { ok: true, at: new Date(NOW).toISOString(), readings: got.reduce((n, e) => n + e.rows.length, 0) };
  } catch (e) {
    sources[name] = { ok: false, at: before.sources?.[name]?.ok ? before.sources[name].at : before.sources?.[name]?.at ?? null, error: String(e.message) };
  }
  console.log(name, JSON.stringify(sources[name]), `${Math.round((Date.now() - t) / 1000)} s`);
};
const runAll = (names) => Promise.all([
  (async () => { for (const folder of names.filter((n) => n in PARTNERS)) await run(folder); })(),
  ...names.filter((n) => !(n in PARTNERS)).map(run),
]);
const due = (n) => {
  const last = before.sources?.[n];
  return !HOURLY.has(n) || !last?.ok || new Date(NOW).getUTCMinutes() >= 30 || NOW - Date.parse(last.at) > PARTNERS_EVERY;
};
for (const n of Object.keys(jobs)) if (!due(n)) sources[n] = before.sources[n];
await runAll(Object.keys(jobs).filter(due));
// Some of GitHub's machines cannot reach some servers for a while (the first run, Dec 22, 2026: all but the airports
// timed out; minutes later another machine reached every one). One more try after a pause.
const missed = () => Object.keys(jobs).filter((n) => !sources[n].ok);
if (missed().length && Date.now() < DEADLINE) {
  datamartDown = null;
  await new Promise((r) => setTimeout(r, 60_000));
  await runAll(missed());
}

const entries = lib.join(held, fresh, NOW);
const cells = lib.toCells(entries);
rmSync(cellDir, { recursive: true, force: true });
mkdirSync(cellDir, { recursive: true });
for (const [k, c] of cells) writeFileSync(pathJoin(cellDir, `${k}.json`), JSON.stringify(c));

const latest = lib.latestCells(heldLatest, freshLatest, NOW);
rmSync(latestDir, { recursive: true, force: true });
mkdirSync(latestDir, { recursive: true });
for (const [k, stations] of latest) writeFileSync(pathJoin(latestDir, `${k}.json`), JSON.stringify({ stations }));

// The US lists change rarely: once a week, and kept when asking fails.
let us = before.us ?? null;
if (!us || NOW - Date.parse(us.at) > 7 * DAY) {
  try {
    const nws = [];
    let url = 'https://api.weather.gov/stations?limit=500';
    // The last page still names a next one; it comes back empty.
    for (let page = 0; url && page < 400; page++) {
      const d = await must(url, 'json');
      if (!d.features?.length) break;
      nws.push(...lib.parseNws(d.features));
      const next = d.pagination?.next;
      // The answer names the next page: followed only on the same server.
      url = next && new URL(next).origin === 'https://api.weather.gov' ? next : null;
    }
    const snotel = lib.parseSnotel(await must('https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=*:*:SNTL&activeOnly=true', 'json'));
    if (nws.length < 5000 || snotel.length < 500) throw new Error(`US lists too short: ${nws.length}, ${snotel.length}`);
    const lists = lib.usCells(nws, snotel);
    rmSync(usDir, { recursive: true, force: true });
    mkdirSync(usDir, { recursive: true });
    for (const [k, c] of lists) writeFileSync(pathJoin(usDir, `${k}.json`), JSON.stringify(c));
    us = { at: new Date(NOW).toISOString(), nws: nws.length, snotel: snotel.length, cells: [...lists.keys()].sort() };
    console.log('us', nws.length, snotel.length);
  } catch (e) {
    console.log('us lists', e.message);
  }
}

if (places) writeFileSync(placesFile, JSON.stringify(places));
writeFileSync(pathJoin(OUT, 'index.json'), JSON.stringify({ made: new Date(NOW).toISOString(), stations: entries.length, cells: [...cells.keys()].sort(), latest: [...latest.keys()].sort(), us, sources }, null, 1));
console.log(`${entries.length} stations in ${cells.size} cells; ${[...latest.values()].flat().length} newest readings in ${latest.size}`);
// Tells the workflow to try again on another machine (.github/workflows/stations.yml).
if (missed().length || !us) { console.error(`not reached: ${missed().join(', ')}${us ? '' : ' US lists'}`); process.exitCode = 3; }
