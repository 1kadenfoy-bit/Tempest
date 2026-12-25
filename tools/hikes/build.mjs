// Builds the hikes of all of Canada (docs/sections/maps.md, "The hikes"):
//
//   node --max-old-space-size=13000 tools/hikes/build.mjs --work=<folder> [--step=cut|areas|finish]
//
// The folder holds the cut OpenStreetMap files of the release "trail-source"
// (.github/workflows/trail-source.yml). Without --step it does all three:
//   cut     the country into areas of about as many trails each
//   areas   each area's hikes worked out, three at a time (area.mjs)
//   finish  parks and provinces, what the parks publish, climbs; writes public/hikes/
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { climbs } from './climb.mjs';
import { cutAll } from './cut.mjs';
import { matchPublished, withNames } from './finish.mjs';
import { officialTrails } from './official.mjs';
import { readParks, readProvinces } from './parks.mjs';
import { readSource } from './source.mjs';
import { writeHikes } from './write.mjs';

const CANADA = [-141, 41, -52, 84];
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const work = arg('work', 'hikes-data'), step = arg('step', 'all'), out = arg('out', 'public/hikes');
const t0 = Date.now(), log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s}`);
const does = (s) => step === 'all' || step === s;

if (does('cut')) {
  if (!existsSync(`${work}/official.json`)) writeFileSync(`${work}/official.json`, JSON.stringify(officialTrails(log)));
  cutAll(readSource(work, null, log), CANADA, `${work}/areas`, log);
}
if (does('areas')) {
  mkdirSync(`${work}/out`, { recursive: true });
  const todo = readdirSync(`${work}/areas`).map((f) => parseInt(f)).sort((a, b) => b - a);
  await Promise.all([0, 1, 2].map(async () => {
    while (todo.length) {
      const k = todo.pop();
      const { stdout } = await promisify(execFile)('node', ['--max-old-space-size=5000', 'tools/hikes/area.mjs', `${work}/areas/${k}.bin`, `${work}/official.json`, `${work}/out/${k}.ndjson`]);
      log(`area ${k}: ${stdout.trim()}`);
    }
  }));
}
if (does('finish')) {
  let hikes = []; const places = [], starts = [];
  for (const f of readdirSync(`${work}/out`)) for (const l of readFileSync(`${work}/out/${f}`, 'utf8').split('\n')) {
    if (!l) continue;
    const r = JSON.parse(l);
    (r.t === 'hike' ? hikes : r.t === 'place' ? places : starts).push(r);
  }
  log(`${hikes.length} hikes, ${places.length} places, ${starts.length} starts`);
  const parkAt = readParks(`${work}/land.osm.pbf`), provinceAt = readProvinces(`${work}/provinces.osm.pbf`);
  for (const h of hikes) {
    const end = h.shape === 'loop' ? h.line[h.line.length >> 1] : h.line[h.line.length - 1];
    const [a, b] = [parkAt(end), parkAt(h.line[0])];
    h.park = (a && b ? (a.rank <= b.rank ? a : b) : a ?? b)?.name;
    h.where = provinceAt(h.line[0]) ?? provinceAt(end);
  }
  hikes = withNames(hikes);
  log(`${hikes.length} of them with a name of their own, in Canada`);
  const { parks } = JSON.parse(readFileSync('tools/hikes/published/parks-canada.json', 'utf8'));
  const published = Object.entries(parks).flatMap(([park, v]) => v.hikes.map((h) => ({ park, ...h })));
  const report = matchPublished(hikes, published, Object.fromEntries(Object.entries(parks).map(([k, v]) => [k, v.box])));
  log(`${report.filter((r) => r.hit).length} of ${published.length} hikes published by Parks Canada found`);
  writeFileSync(`${work}/report.json`, JSON.stringify(report.map((r) => ({ ...r.p, hit: r.hit?.name, near: r.near && [r.near.name, r.near.m, r.near.shape] })), null, 1));
  await climbs(hikes, `${work}/dem`, log);
  const osm = readFileSync(`${work}/about.txt`, 'utf8').match(/\d{4}-\d\d-\d\d/)?.[0];
  const n = writeHikes(hikes, places, starts, { map: osm, made: new Date().toISOString().slice(0, 10) }, out);
  log(`${n.squares} squares written to ${out}`);
}
