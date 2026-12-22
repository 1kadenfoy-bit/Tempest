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
//   us/<w>_<s>.json     the US station lists (asked for once a week); their
//                       readings the app asks for itself
//
// A source that fails keeps its last readings, which age and then go; the
// error is in index.json. Nothing is estimated: values out of an instrument's
// range are left out, and units are converted.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join as pathJoin } from 'node:path';
import * as lib from './lib.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/stations/relay.mjs <folder>'); process.exit(2); }

const NOW = Date.now();
const DAY = 86_400_000;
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
};
/** Newest hourly reports read per station and run: fills a first run or a gap without asking for a whole day. */
const MAX_FILES = 6;

async function get(url, as = 'text') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : as === 'gz' ? gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8') : await res.text();
    } catch (e) {
      if (attempt >= 3) throw new Error(`${url}: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
const must = async (url, as) => {
  const r = await get(url, as);
  if (r === null) throw new Error(`${url}: not there`);
  return r;
};

/** Runs `work` over a list, a few at a time. */
async function each(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await work(queue.shift()); }));
}

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const cellDir = pathJoin(OUT, 'cells'), usDir = pathJoin(OUT, 'us');
const held = existsSync(cellDir) ? readdirSync(cellDir).flatMap((f) => lib.fromCell(readJson(pathJoin(cellDir, f)))) : [];
const before = existsSync(pathJoin(OUT, 'index.json')) ? readJson(pathJoin(OUT, 'index.json')) : {};
const newestHeld = new Map(held.map((e) => [`${e.station.src}:${e.station.path ?? e.station.id}`, e.rows.at(-1)[0]]));

/** One partner folder: today's, and yesterday's in the first hours of the UTC day, when its last reports still arrive. */
async function partner(folder, src) {
  const day = (t) => new Date(t).toISOString().slice(0, 10).replaceAll('-', '');
  const root = (d) => `https://dd.weather.gc.ca/${d}/WXO-DD/observations/swob-ml/partners/${folder}/${d}/`;
  const days = new Date(NOW).getUTCHours() < 4 ? [day(NOW - DAY), day(NOW)] : [day(NOW)];
  const out = [];
  let failed = 0, asked = 0;
  for (const d of days) {
    const html = await get(root(d));
    if (html === null) continue;
    await each(lib.listing(html), 6, async (name) => {
      const path = `${folder}/${name}`;
      try {
        asked++;
        const files = lib.listing((await get(`${root(d)}${name}/`)) ?? '');
        for (const file of lib.wantedFiles(files, newestHeld.get(`${src}:${path}`) ?? 0, MAX_FILES)) {
          const xml = await get(`${root(d)}${name}/${file}`);
          const r = xml === null ? null : lib.parseSwob(xml, src);
          if (r?.row) out.push({ station: { ...r.station, path }, rows: [r.row] });
        }
      } catch { failed++; }
    });
  }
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
  airports: async () => {
    const cache = 'https://aviationweather.gov/data/cache';
    const names = new Map((await must(`${cache}/stations.cache.json.gz`, 'gz').then(JSON.parse)).filter((s) => s.icaoId).map((s) => [s.icaoId, s.site]));
    return lib.parseMetars(await must(`${cache}/metars.cache.csv.gz`, 'gz'), names, 'airports');
  },
};

const sources = {};
const fresh = [];
// One folder of the Datamart at a time, the other two beside it.
const run = async (name) => {
  const t = Date.now();
  try {
    const got = await jobs[name]();
    fresh.push(...got);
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
await runAll(Object.keys(jobs));
// Some of GitHub's machines cannot reach some servers for a while (the first run, Dec 22, 2026: all but the airports
// timed out; minutes later another machine reached every one). One more try after a pause.
const missed = () => Object.keys(jobs).filter((n) => !sources[n].ok);
if (missed().length) {
  await new Promise((r) => setTimeout(r, 60_000));
  await runAll(missed());
}

const entries = lib.join(held, fresh, NOW);
const cells = lib.toCells(entries);
rmSync(cellDir, { recursive: true, force: true });
mkdirSync(cellDir, { recursive: true });
for (const [k, c] of cells) writeFileSync(pathJoin(cellDir, `${k}.json`), JSON.stringify(c));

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
      url = d.pagination?.next;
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

writeFileSync(pathJoin(OUT, 'index.json'), JSON.stringify({ made: new Date(NOW).toISOString(), stations: entries.length, cells: [...cells.keys()].sort(), us, sources }, null, 1));
console.log(`${entries.length} stations in ${cells.size} cells`);
// Tells the workflow to try again on another machine (.github/workflows/stations.yml).
if (missed().length || !us) { console.error(`not reached: ${missed().join(', ')}${us ? '' : ' US lists'}`); process.exitCode = 3; }
