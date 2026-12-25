// The official trails: what Canada's parks and provinces publish as open data,
// each as { source, name, rating, lines }. They name and rate OpenStreetMap's
// trails, and add the ones it does not have (tools/hikes/make.mjs).
//
//   node tools/hikes/official.mjs --out=hikes-data/official.json
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SOURCES = {
  'parks-canada': { title: 'Parks Canada', licence: 'Open Government Licence - Canada', link: 'https://open.canada.ca/data/en/dataset/64a90e8d-5bc0-4027-8645-b5881b4068d4' },
  sepaq: { title: 'Sépaq', licence: 'CC BY 4.0', link: 'https://www.donneesquebec.ca/recherche/dataset/sentiers-estivaux' },
  bc: { title: 'Recreation Sites and Trails BC', licence: 'Open Government Licence - British Columbia', link: 'https://catalogue.data.gov.bc.ca/dataset/recreation-line' },
  ontario: { title: 'Ontario Trail Network', licence: 'Open Government Licence - Ontario', link: 'https://data.ontario.ca/dataset/2bf9f4e2-7fdb-4568-9f55-731ad96c94e2' },
  alberta: { title: 'Government of Alberta', licence: 'Open Government Licence - Alberta', link: 'https://open.alberta.ca/licence' },
  ncc: { title: 'National Capital Commission', licence: 'Open Government Licence - Canada', link: 'https://open.canada.ca' },
  manitoba: { title: 'Government of Manitoba', licence: 'OpenMB Information and Data Use Licence', link: 'https://geoportal.gov.mb.ca' },
};

// curl, not fetch: it reads the machine's own proxy and certificates.
const get = (url) => JSON.parse(execFileSync('curl', ['-sSfL', '--retry', '3', '-m', '180', url], { maxBuffer: 1 << 29 }));
function arcgis(layer) {
  const out = [];
  for (;;) {
    const d = get(`${layer}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson&geometryPrecision=6&resultRecordCount=1000&resultOffset=${out.length}`);
    out.push(...d.features);
    if (!d.features.length || !(d.exceededTransferLimit || d.properties?.exceededTransferLimit)) return out;
  }
}
const linesOf = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []);
const say = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** "BETA LAKE TRAIL" as a name is written. */
export const titled = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(\-/])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Of|The|And|To|At|In|On|For)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase()).replace(/\bMt\b/g, 'Mount') : s);

/** Quebec's map grid (EPSG:32198, Lambert conformal conic on NAD83) to longitude and latitude. */
export function fromQuebecLambert([x, y]) {
  const a = 6378137, f = 1 / 298.257222101, e = Math.sqrt(2 * f - f * f), R = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - (e * Math.sin(p)) ** 2);
  const t = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const p1 = 60 * R, p2 = 46 * R, p0 = 44 * R;
  const n = Math.log(m(p1) / m(p2)) / Math.log(t(p1) / t(p2)), F = m(p1) / (n * t(p1) ** n), r0 = a * F * t(p0) ** n;
  const r = Math.hypot(x, r0 - y), th = Math.atan2(x, r0 - y), T = (r / (a * F)) ** (1 / n);
  let p = Math.PI / 2 - 2 * Math.atan(T);
  for (let i = 0; i < 6; i++) p = Math.PI / 2 - 2 * Math.atan(T * ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2));
  return [+((th / n) / R - 68.5).toFixed(6), +(p / R).toFixed(6)];
}

const RATE = { 1: 'easy', 2: 'moderate', 3: 'difficult', facile: 'easy', 'intermédiaire': 'moderate', moyen: 'moderate', difficile: 'difficult', 'très difficile': 'difficult', easy: 'easy', moderate: 'moderate', difficult: 'difficult' };
const rate = (s) => RATE[say(s).split(' / ')[0].toLowerCase()] ?? null;

/** Every official trail for walking, grouped by its name: one entry per name and park. */
export function officialTrails(log = console.error) {
  const by = new Map();
  const add = (source, name, area, rating, lines) => {
    name = say(name);
    if (name.length < 3 || !lines.length || /^(unknown|n\/a|unnamed|sans nom)$/i.test(name)) return;
    const k = `${source}|${area}|${name.toLowerCase()}`;
    const o = by.get(k) ?? { source, name, area, rating, lines: [] };
    o.rating ??= rating; o.lines.push(...lines.filter((l) => l.length > 1));
    by.set(k, o);
  };
  const count = (s) => log(`${s}: ${[...by.values()].filter((o) => o.source === s).length} trails`);

  for (const { properties: p, geometry } of arcgis('https://services2.arcgis.com/wCOMu5IS7YdSyPNx/arcgis/rest/services/vw_Trails_Sentiers_APCA_V2_FGP/FeatureServer/0')) {
    if (p.Official_Officiel === 0) continue;
    // The names repeat across parks; a degree square keeps them apart.
    const l = linesOf(geometry); if (!l.length) continue;
    add('parks-canada', p.Name_Official_e || p.Label_e_5k_less, `${Math.round(l[0][0][0])},${Math.round(l[0][0][1])}`, rate(p['Summer_Classification_Été']), l);
  }
  count('parks-canada');
  for (const { properties: p, geometry } of get('https://www.donneesquebec.ca/recherche/dataset/f5c2e540-4416-4e90-9520-7837b8e31346/resource/81d32e61-16b8-4ccd-a0c4-c34e220e4420/download/sentieretel.json').features) {
    if (![p.Usager, p.Usager_2, p.Usager_3, p.Usager_4].some((u) => /^p[ée]destre/i.test(say(u))) || p.Etat !== 'Existant') continue;
    const l = linesOf(geometry).map((x) => x.map(fromQuebecLambert));
    for (const k of [1, 2, 3, 4, 5, 6]) add('sepaq', p[`Toponyme${k}`], p.Code_etab, rate(p.Niv_diff), l);
  }
  count('sepaq');
  const L = 'WHSE_FOREST_TENURE.FTEN_RECREATION_LINES_SVW';
  for (const at of [0, 10000, 20000]) {
    for (const { properties: p, geometry } of get(`https://openmaps.gov.bc.ca/geo/pub/${L}/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=pub:${L}&outputFormat=application%2Fjson&srsName=EPSG:4326&sortBy=OBJECTID&count=10000&startIndex=${at}`).features) {
      if (p.LIFE_CYCLE_STATUS_CODE !== 'ACTIVE' || p.RECREATION_VIEW_IND !== 'Y') continue;
      if (!/trail|route|lake|falls|mountain|mt\b/i.test(p.PROJECT_NAME) || /snowmobil|sled|ski|nordic|bike|cycl|mtb|motor|atv|orv|dirt|moto|quad|equest|horse|interpretive forest|network|access$/i.test(p.PROJECT_NAME)) continue;
      add('bc', titled(say(p.PROJECT_NAME)), p.FOREST_FILE_ID, null, linesOf(geometry));
    }
  }
  count('bc');
  for (const { properties: p, geometry } of arcgis('https://ws.lioservices.lrc.gov.on.ca/arcgis2/rest/services/LIO_OPEN_DATA/LIO_Open04/MapServer/19')) {
    if (!/hiking|walking/i.test(p.PERMITTED_USES ?? '') || p.ON_ROAD_FLG === 'Yes') continue;
    add('ontario', p.TRAIL_NAME, p.TRAIL_ASSOCIATION ?? '', null, linesOf(geometry));
  }
  count('ontario');
  for (const { properties: p, geometry } of arcgis('https://geospatial.alberta.ca/mimas/rest/services/recreation/alberta_designated_and_provincial_trails/FeatureServer/1')) add('alberta', p.name, '', null, linesOf(geometry));
  count('alberta');
  for (const { properties: p, geometry } of arcgis('https://services2.arcgis.com/WLyMuW006nKOfa5Z/arcgis/rest/services/NCC_Paths_and_Trails/FeatureServer/1')) if (p.HIKING === 'Y') add('ncc', p.TRAIL_NAME, p.SECTOR, rate(p.DIFFICULTY), linesOf(geometry));
  count('ncc');
  for (const { properties: p, geometry } of arcgis('https://services.arcgis.com/mMUesHYPkXjaFGfS/arcgis/rest/services/Manitoba_Wildlife_Management_Areas_Official_Trails_and_Points_of_Interest/FeatureServer/0')) if (/walking|designated/i.test(p.Type ?? '')) add('manitoba', p.Trail_Name, p.WMA_Name, null, linesOf(geometry));
  count('manitoba');
  return [...by.values()];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'hikes-data/official.json';
  writeFileSync(out, JSON.stringify(officialTrails()));
}
