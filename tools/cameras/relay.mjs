// The camera helper: once a day, copies the lists of the cameras outside BC
// (which cameras there are, where they stand, their pictures' addresses) into
// small files the app reads (Kaden, Dec 22, 2026: cameras "should cover the
// same area as weather stations"). The lists are up to 12 MB each and some
// servers let no web page read them. It copies no picture: the app shows each
// one from its source's own address. No server. Runs with the station helper
// (.github/workflows/stations.yml), on the same branch "station-data".
//
// Six provinces' road services give their list only with a free key of the
// owner's. The keys are the repository's secrets, handed over as KEY_511_ON and
// so on; a province without its key is passed over. No key is ever written out.
//
//   node tools/cameras/relay.mjs <folder> [source …]
//
// Writes, in <folder>/cameras/:
//   index.json      when it ran, the 5° cells there are, each source's state
//   <w>_<s>.json    the camera places in that cell (tools/cameras/lib.mjs)
//
// Each source is asked again 20 hours after it last answered. One that fails
// keeps its last list and is asked again by the next run.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as lib from './lib.mjs';

const [OUT, ...ONLY] = process.argv.slice(2);
if (!OUT) { console.error('usage: node tools/cameras/relay.mjs <folder> [source …]'); process.exit(2); }

const NOW = Date.now();
const EVERY = 20 * 3_600_000;
const HEADERS = { 'user-agent': 'tempest-camera-relay' };

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res[as]();
    } catch (e) {
      if (attempt >= 3) throw new Error(`${url.split('?')[0]}: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

/** Several pages, a few at a time: address to text. One that fails is missing; when most do, the source has failed. */
async function pagesAt(urls) {
  const queue = [...urls], pages = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      try { pages.set(url, await get(url, 'text')); } catch { /* missing */ }
    }
  }));
  if (pages.size < urls.length / 2) throw new Error(`only ${pages.size} of ${urls.length} pages answered`);
  return pages;
}

/** Every row of an ArcGIS layer, a page at a time. */
async function layer(url) {
  const rows = [];
  for (let page = 0; page < 20; page++) {
    const json = await get(`${url}/query?where=1%3D1&outFields=*&outSR=4326&f=json&resultOffset=${rows.length}`);
    if (json.error) throw new Error(`${url}: ${json.error.message}`);
    const got = lib.arcgisRows(json);
    rows.push(...got);
    if (!json.exceededTransferLimit || !got.length) break;
  }
  return rows;
}

const AGOL = 'https://services.arcgis.com', AGOL1 = 'https://services1.arcgis.com', AGOL2 = 'https://services2.arcgis.com';
const HOUR = 3_600_000;

/** A province's road service, with its key. */
const service511 = (host, key, least) => ({ least, key, ask: async () => lib.roads511(await get(`https://${host}/api/v2/get/cameras?key=${encodeURIComponent(process.env[key])}&format=json`)) });

let openDataHub;
/** South Tyrol's Open Data Hub, asked once for the two sources read from it. */
const alps = () => (openDataHub ??= get('https://tourism.api.opendatahub.com/v1/WebcamInfo?pagenumber=1&pagesize=5000&active=true&fields=Id,Source,Active,LicenseInfo,GpsInfo,Detail.de.Title,Detail.en.Title,Detail.it.Title,ImageGallery,ContactInfos.de.Url'));

const MLIT = 'https://www.road-info-prvs.mlit.go.jp/roadinfo/';
/** Japan's highway cameras: the ministry's map page names the folder of its newest lists, one per region (81 to 90). */
async function japanRoads() {
  const folder = /backup\/\d+\/\w+\//.exec(await get(`${MLIT}pc/pcTop_00_0.html`, 'text'))?.[0];
  if (!folder) throw new Error('its page names no list');
  const regions = await Promise.all(Array.from({ length: 10 }, (_, i) => get(`${MLIT}${folder}ImageList/${81 + i}.json`)));
  return regions.flatMap(lib.japanRoads);
}

/**
 * Each source: how to ask for its cameras, and the fewest a good answer has.
 * `check`: its list also names cameras that are gone or switched off, so each
 * picture's age is asked for (not the picture), and older ones are left out.
 * `blank`: the size of the picture that says there is none just now.
 * `key`: the name of the key it needs.
 */
const SOURCES = {
  'ca-highways': { least: 2000, ask: async () => (await Promise.all(Array.from({ length: 12 }, (_, i) => get(`https://cwwp2.dot.ca.gov/data/d${i + 1}/cctv/cctvStatusD${String(i + 1).padStart(2, '0')}.json`)))).flatMap(lib.caltrans) },
  'alert-california': { least: 500, ask: async () => lib.alertCalifornia(await layer(`${AGOL}/BLN4oKB0N1YSgvY8/ArcGIS/rest/services/CalOES_California_Webcams/FeatureServer/0`)) },
  'wa-highways': { least: 800, ask: async () => lib.washington(await layer('https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoCamerasWeather/FeatureServer/0')) },
  'or-highways': { least: 500, ask: async () => lib.oregon(await layer(`${AGOL}/uUvqNMGPm7axC2dD/arcgis/rest/services/TripCheck_Cameras/FeatureServer/0`)) },
  'ia-highways': { least: 500, check: 6 * HOUR, ask: async () => lib.iowa(await layer(`${AGOL}/8lRhdTsQyJpO52F1/arcgis/rest/services/Traffic_Cameras_View/FeatureServer/0`)) },
  'ky-highways': { least: 100, check: 6 * HOUR, ask: async () => lib.kentucky(await layer(`${AGOL2}/CcI36Pduqd0OR4W9/arcgis/rest/services/trafficCamerasCur_Prd/FeatureServer/0`)) },
  'la-highways': { least: 200, ask: async () => lib.louisiana(await layer(`${AGOL1}/fXHQyq63u0UsTeSM/arcgis/rest/services/DOTD_Traffic_Cameras/FeatureServer/0`)) },
  'fl-highways': { least: 1500, check: 6 * HOUR, ask: async () => lib.florida(await layer(`${AGOL}/3wFbqsFPLeKqOlIK/arcgis/rest/services/FL511_Traffic_Cameras/FeatureServer/0`)) },
  'il-lake-county': { least: 200, ask: async () => lib.lakeCounty(await layer(`${AGOL2}/aIrBD8yn1TDTEXoz/arcgis/rest/services/TrafficCamerasTM_Public/FeatureServer/0`)) },
  'king-county': { least: 40, ask: async () => lib.kingCounty(await layer(`${AGOL}/Ej0PsM5Aw677QF1W/arcgis/rest/services/TRAFFICCAMERA_POINT_2029/FeatureServer/0`)) },
  austin: { least: 300, check: 3 * HOUR, ask: async () => lib.austin(await layer(`${AGOL}/0L95CJ0VTaxqcmED/arcgis/rest/services/TRANSPORTATION_traffic_cameras/FeatureServer/0`)) },
  toronto: { least: 150, ask: async () => lib.toronto(await get('https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/a3309088-5fd4-4d34-8297-77c8301840ac/resource/4a568300-c7f8-496d-b150-dff6f5dc6d4f/download/traffic-camera-list-4326.geojson')) },
  calgary: { least: 100, ask: async () => lib.calgary(await get('https://data.calgary.ca/resource/k7p9-kppz.json?$limit=5000')) },
  'usgs-rivers': { least: 400, ask: async () => lib.rivers(await get('https://api.waterdata.usgs.gov/nims/v0/cameras'), NOW) },
  'noaa-buoys': { least: 20, ask: async () => lib.buoys(await get('https://www.ndbc.noaa.gov/buoycams.php')) },
  'us-parks': { least: 10, ask: async () => lib.parks(await layer(`${AGOL1}/fBc8EJBxQRMcHlei/arcgis/rest/services/Air_Quality_Monitoring_Map_WFL1/FeatureServer/9`)) },
  'foto-webcam': { least: 150, ask: async () => lib.fotoWebcam(await get('https://www.foto-webcam.eu/webcam/include/metadata.php')) },
  'sk-highways': { least: 40, ask: async () => lib.saskatchewan(await layer(`${AGOL}/wjcPoefzjpzCgffS/ArcGIS/rest/services/Saskatchewan_Highway_Hotline/FeatureServer/0`)) },
  'ns-highways': { least: 30, check: 6 * HOUR, ask: async () => lib.novaScotia() },
  'on-511': service511('511on.ca', 'KEY_511_ON', 300),
  'ab-511': service511('511.alberta.ca', 'KEY_511_AB', 100),
  'mb-511': service511('www.manitoba511.ca', 'KEY_511_MB', 20),
  'nb-511': service511('511.gnb.ca', 'KEY_511_NB', 20),
  'nl-511': service511('511nl.ca', 'KEY_511_NL', 10),
  'yt-511': service511('511yukon.ca', 'KEY_511_YT', 5),
  vancouver: {
    least: 300, check: 24 * HOUR, ask: async () => {
      const rows = await get('https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/web-cam-url-links/exports/json');
      return lib.vancouver(rows, await pagesAt([...new Set(rows.map((r) => r.url).filter((u) => /^https:\/\/trafficcams\.vancouver\.ca\//.test(u)))]));
    },
  },
  feratel: { least: 600, check: 24 * HOUR, blank: 44732, ask: async () => lib.feratel(await alps()) },
  dolomites: { least: 60, check: 24 * HOUR, blank: 44732, ask: async () => lib.dolomites(await alps()) },
  slovenia: { least: 3, check: 24 * HOUR, ask: async () => lib.slovenia() },
  // Its page says itself which cameras are running.
  kyrgyzstan: { least: 10, ask: async () => lib.kyrgyzstan(await get('https://kg.camera/en', 'text')) },
  'jp-volcanoes': { least: 50, ask: async () => lib.japanVolcanoes(await pagesAt(lib.VOLCANO_PAGES)) },
  'jp-highways': { least: 1500, ask: japanRoads },
  mexico: { least: 4, check: 24 * HOUR, ask: async () => lib.mexico() },
};

/** Asks for a picture's age and size: some servers answer only a request for the picture itself, which is let go once its headers are in. */
async function headers(url) {
  const ask = (method) => fetch(url, { method, headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  let res = await ask('HEAD');
  if (res.status === 405) { res = await ask('GET'); await res.body?.cancel(); }
  return res;
}

/** The addresses among `places` without a picture newer than `maxAge`. A server that does not answer says nothing about its camera. */
async function deadAmong(places, maxAge, blank) {
  const queue = places.flatMap((p) => p[8].map((q) => q[0]));
  const dead = new Set();
  let answered = 0;
  const total = queue.length;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        const res = await headers(url);
        if (res.status >= 500) continue;
        answered++;
        const at = Date.parse(res.headers.get('last-modified') ?? '');
        if (!res.ok || (at && NOW - at > maxAge) || (blank && Number(res.headers.get('content-length')) === blank)) dead.add(url);
      } catch { /* no answer */ }
    }
  }));
  if (answered < total / 2) throw new Error(`only ${answered} of ${total} pictures answered`);
  return dead;
}

const dir = join(OUT, 'cameras');
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const before = existsSync(join(dir, 'index.json')) ? read('index.json') : { sources: {} };
const held = Map.groupBy(existsSync(dir) ? readdirSync(dir).filter((f) => f !== 'index.json').flatMap((f) => read(f).places) : [], (p) => p[1]);

const sources = {}, lists = new Map();
await Promise.all(Object.entries(SOURCES).map(async ([id, s]) => {
  const last = before.sources[id];
  lists.set(id, held.get(id) ?? []);
  if (s.key && !process.env[s.key]) { if (last) sources[id] = last; console.log(id, `no ${s.key}: passed over`); return; }
  if (ONLY.length ? !ONLY.includes(id) : last?.ok && NOW - Date.parse(last.at) < EVERY) { if (last) sources[id] = last; return; }
  const t = Date.now();
  try {
    let got = lib.places(id, await s.ask());
    if (s.check) got = lib.without(got, await deadAmong(got, s.check, s.blank));
    const pictures = got.reduce((n, p) => n + p[8].length, 0);
    if (pictures < s.least) throw new Error(`only ${pictures} pictures`);
    lists.set(id, got);
    sources[id] = { ok: true, at: new Date(NOW).toISOString(), places: got.length, pictures };
  } catch (e) {
    sources[id] = { ...last, ok: false, at: last?.at ?? null, error: String(e.message) };
  }
  console.log(id, JSON.stringify(sources[id]), `${Math.round((Date.now() - t) / 1000)} s`);
}));

const cells = lib.toCells([...lists.values()].flat());
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const [k, places] of cells) writeFileSync(join(dir, `${k}.json`), JSON.stringify({ places }));
writeFileSync(join(dir, 'index.json'), JSON.stringify({ made: new Date(NOW).toISOString(), cells: [...cells.keys()].sort(), sources }, null, 1));
console.log(`${[...cells.values()].flat().length} camera places in ${cells.size} cells`);
