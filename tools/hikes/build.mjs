// Builds the hikes of all of Canada (docs/sections/maps.md, "The hikes"):
//
//   node --max-old-space-size=13000 tools/hikes/build.mjs --work=<folder> [--step=cut|areas|finish]
//
// With --us=<group> it does the same for a group of US states (states.mjs), whose
// files the workflow hikes-us.yml cuts, and leaves the group's hikes in
// <folder>/group.ndjson. Once every group is done,
//
//   node tools/hikes/build.mjs --work=<folder of the groups' files> --step=join --out=public/hikes-us
//
// writes them out together. No US agency's own list is read yet: the names are the map's.
//
// The folder holds the cut OpenStreetMap files of the release "trail-source"
// (.github/workflows/trail-source.yml). Without --step it does all three:
//   cut     the country into areas of about as many trails each
//   areas   each area's hikes worked out, three at a time (area.mjs)
//   finish  parks and provinces, what the parks publish, climbs; writes public/hikes/
import { execFile } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { climbs } from './climb.mjs';
import { cutAll } from './cut.mjs';
import { matchPublished, withNames } from './finish.mjs';
import { officialTrails } from './official.mjs';
import { readParks, readProvinces } from './parks.mjs';
import { readSource } from './source.mjs';
import { GROUPS, readStates, stateName, US_BOX } from './states.mjs';
import { writeHikes } from './write.mjs';

const us = process.argv.find((a) => a.startsWith('--us='))?.slice(5);
const CANADA = [-141, 41, -52, 84];
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const work = arg('work', 'hikes-data'), step = arg('step', 'all'), out = arg('out', 'public/hikes');
const t0 = Date.now(), log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s}`);
const does = (s) => step === 'all' || step === s;

if (does('cut')) {
  if (!existsSync(`${work}/official.json`)) writeFileSync(`${work}/official.json`, JSON.stringify(us ? [] : officialTrails(log)));
  cutAll(readSource(work, null, log), us ? US_BOX : CANADA, `${work}/areas`, log);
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
  const parkAt = readParks(`${work}/land.osm.pbf`), provinceAt = us ? await readStates() : readProvinces(`${work}/provinces.osm.pbf`);
  for (const h of hikes) {
    const end = h.shape === 'loop' ? h.line[h.line.length >> 1] : h.line[h.line.length - 1];
    const [a, b] = [parkAt(end), parkAt(h.line[0])];
    h.park = (a && b ? (a.rank <= b.rank ? a : b) : a ?? b)?.name;
    h.where = provinceAt(h.line[0]) ?? provinceAt(end);
    // Over the edge of this group's states only part of the map is here: the next group has that hike whole.
    if (us && !GROUPS[us].some((f) => stateName(f) === h.where)) h.where = undefined;
  }
  hikes = withNames(hikes);
  log(`${hikes.length} of them with a name of their own, in ${us ?? 'Canada'}`);
  if (!us) {
    const { parks } = JSON.parse(readFileSync('tools/hikes/published/parks-canada.json', 'utf8'));
    const published = Object.entries(parks).flatMap(([park, v]) => v.hikes.map((h) => ({ park, ...h })));
    const report = matchPublished(hikes, published, Object.fromEntries(Object.entries(parks).map(([k, v]) => [k, v.box])));
    log(`${report.filter((r) => r.hit).length} of ${published.length} hikes published by Parks Canada found`);
    writeFileSync(`${work}/report.json`, JSON.stringify(report.map((r) => ({ ...r.p, hit: r.hit?.name, near: r.near && [r.near.name, r.near.m, r.near.shape] })), null, 1));
  }
  await climbs(hikes, `${work}/dem`, log);
  const osm = readFileSync(`${work}/about.txt`, 'utf8').match(/\d{4}-\d\d-\d\d/)?.[0];
  if (us) {
    writeFileSync(`${work}/group.ndjson`, `${JSON.stringify({ t: 'map', day: osm })}\n`);
    for (const list of [hikes, places, starts]) for (let i = 0; i < list.length; i += 2000) appendFileSync(`${work}/group.ndjson`, list.slice(i, i + 2000).map((x) => `${JSON.stringify(x)}\n`).join(''));
  } else write(hikes, places, starts, osm);
}
if (step === 'join') {
  const all = { hike: [], place: [], start: [], map: [] };
  for (const f of readdirSync(work).filter((f) => f.endsWith('.ndjson'))) for await (const l of createInterface({ input: createReadStream(`${work}/${f}`) })) if (l) { const r = JSON.parse(l); all[r.t].push(r); }
  // A place or a start by a border is in both groups' files.
  const once = (list) => [...new Map(list.map((x) => [`${x.name ?? ''} ${x.at}`, x])).values()];
  write(all.hike, once(all.place), once(all.start), all.map.map((m) => m.day).sort()[0]);
}
function write(hikes, places, starts, map) {
  const n = writeHikes(hikes, places, starts, { map, made: new Date().toISOString().slice(0, 10) }, out);
  log(`${hikes.length} hikes, ${n.squares} squares written to ${out}`);
}
