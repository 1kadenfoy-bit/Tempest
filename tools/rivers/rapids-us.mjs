// The rapids of the United States: tools/rivers/rapids-us.json, which canada.mjs
// --us puts on the map and in the card, as BC's come from its own survey.
//
//   node tools/rivers/rapids-us.mjs <file to write>
//
// Sources, read December 31, 2026:
// - National Hydrography Dataset, US Geological Survey (public domain): every
//   place its surveyors marked as rapids (feature type 431), some with a name.
// - OpenStreetMap (ODbL), through Overpass: rapids with a name or a class.
//
// Writes [lon, lat, name, class] for each, '' where a source gives none.
import { writeFileSync } from 'node:fs';

const NHD = 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer', OVERPASS = 'https://overpass-api.de/api/interpreter';
const RAPIDS = 431, PAGE = 1000, round = (v) => +v.toFixed(5);

async function ask(url, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(300_000), headers: { 'user-agent': 'rapids-build/1.0' }, ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const got = await res.json();
      if (got.error) throw new Error(JSON.stringify(got.error));
      return got;
    } catch (e) {
      if (attempt >= 5) throw new Error(`${url}: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 10_000));
    }
  }
}
/** The middle of a feature: a point's own place, a line's middle point, an outline's average. */
function middleOf({ type, coordinates: c }) {
  if (type === 'Point') return c;
  if (type === 'MultiPoint') return c[0];
  if (type === 'LineString') return c[c.length >> 1];
  if (type === 'MultiLineString') return c[c.length >> 1][c[c.length >> 1].length >> 1];
  const ring = type === 'Polygon' ? c[0] : c[0][0];
  return [0, 1].map((k) => ring.reduce((s, p) => s + p[k], 0) / ring.length);
}

const out = [];
for (const layer of (await ask(`${NHD}?f=json`)).layers) {
  if (layer.subLayerIds?.length) continue;
  try {
    const { fields } = await ask(`${NHD}/${layer.id}?f=json`), field = (name) => (fields ?? []).find((f) => f.name.toLowerCase() === name)?.name, type = field('ftype'), named = field('gnis_name'), id = (fields ?? []).find((f) => f.type === 'esriFieldTypeOID')?.name;
    console.error(`${layer.id} ${layer.name}: ${type ?? 'no type'}, ${named ?? 'no name'}, ${id}`);
    if (!type || !/point|line|area/i.test(layer.name) || /flowline|waterbody/i.test(layer.name)) continue;
    const query = (more) => ask(`${NHD}/${layer.id}/query`, { where: `${type}=${RAPIDS}`, ...more });
    const { objectIds } = await query({ returnIdsOnly: 'true', f: 'json' }), ids = objectIds ?? [];
    let got = 0;
    for (let from = 0; from < ids.length; from += PAGE) {
      const { features = [] } = await ask(`${NHD}/${layer.id}/query`, { objectIds: ids.slice(from, from + PAGE).join(), outFields: [named, id].filter(Boolean).join(), outSR: '4326', geometryPrecision: '5', f: 'geojson' });
      for (const f of features) if (f.geometry) { const [lon, lat] = middleOf(f.geometry); out.push([round(lon), round(lat), (named && f.properties[named]) || '', '']); }
      got += features.length;
    }
    console.error(`  ${got} of ${ids.length} rapids`);
  } catch (e) { console.error(`  FAILED ${layer.name}: ${e.message}`); }
}
const surveyed = out.length;
try {
  const { elements } = await ask(OVERPASS, { data: `[out:json][timeout:280];area["ISO3166-1"="US"][admin_level=2]->.us;(nwr["waterway"="rapids"](area.us);nwr["whitewater:rapid_grade"](area.us);nwr["whitewater:rapid_name"](area.us););out tags center;` });
  for (const { tags = {}, lat, lon, center } of elements) {
    const name = tags['whitewater:rapid_name'] ?? tags.name ?? '', grade = tags['whitewater:rapid_grade'] ?? tags.rapids ?? '';
    out.push([round(lon ?? center.lon), round(lat ?? center.lat), name, /^(\d|[IV]+\b)/.test(grade) ? grade : '']);
  }
} catch (e) { console.error(`FAILED OpenStreetMap: ${e.message}`); }
console.error(`${surveyed} surveyed, ${out.length - surveyed} of OpenStreetMap's, ${out.filter((r) => r[2]).length} named, ${out.filter((r) => r[3]).length} with a class`);
writeFileSync(process.argv[2], `[\n${out.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
