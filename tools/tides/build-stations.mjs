// Makes public/tides/stations.bin: every tide station the app predicts from,
// with its tide waves, small enough to come with the app and work without
// signal.
//
//   node tools/tides/build-stations.mjs
//
// Source: the npm package @neaps/tide-database (its version is pinned below),
// which gathers NOAA's published tide waves (public domain) and TICON-4
// (Hart-Davis and others, 2025: tide waves worked out from the world's public
// gauge records, CC BY 4.0). Its few stations whose licence forbids commercial
// use are left out, as are its stations of tidal streams.
//
// The file (little-endian): 'TIDE', a 4-byte length, that many bytes of JSON,
// then for every station in turn its waves: one byte each naming the wave,
// two bytes each of size (mm), two bytes each of delay (hundredths of a degree).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PACKAGE = '@neaps/tide-database@0.10.20260924';
/** Waves smaller than this (m) are left out, and at most this many are kept, largest first. */
const SMALLEST = 0.003, MOST = 40;
/** Two stations closer than this (km) are the same place: the one with more waves stays. */
const SAME_KM = 0.6;

const dir = mkdtempSync(join(tmpdir(), 'tides-'));
execFileSync('npm', ['install', '--silent', '--no-save', '--ignore-scripts', '--prefix', dir, PACKAGE], { stdio: 'inherit' });
const { stations } = await import(join(dir, 'node_modules/@neaps/tide-database/dist/node/index.js'));

/** The middle level above the zero that heights are counted from (m): the chart's own zero where it is known, else the lowest tide the moon and sun can make. */
function middle(s) {
  const d = s.datums, zero = d[s.chart_datum];
  // Canada's gauges already count from the chart's zero.
  if (s.country_code === 'CA' && Math.abs(d.LAT) < 0.5) return d.MSL;
  if (zero === undefined || ['MSL', 'STND'].includes(s.chart_datum)) return d.MSL - d.LAT;
  return d.MSL - zero;
}

const usable = stations.filter((s) => s.kind === 'tide' && s.license.commercial_use && s.harmonic_constituents.length >= 4 && Number.isFinite(s.datums?.MSL) && Number.isFinite(s.datums?.LAT));
const waves = (s) => s.harmonic_constituents.filter((c) => c.amplitude >= SMALLEST).sort((a, b) => b.amplitude - a.amplitude).slice(0, MOST);
const km = (a, b) => Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180)) * 111.32;

const kept = [], near = new Map();
for (const s of [...usable].sort((a, b) => waves(b).length - waves(a).length || (a.id < b.id ? -1 : 1))) {
  const i = Math.floor(s.latitude * 20), j = Math.floor(s.longitude * 20);
  let twin = false;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of near.get(`${i + a},${j + b}`) ?? []) if (km(s, o) < SAME_KM) twin = true;
  if (twin || !waves(s).length) continue;
  kept.push(s);
  near.set(`${i},${j}`, [...(near.get(`${i},${j}`) ?? []), s]);
}
kept.sort((a, b) => a.latitude - b.latitude || a.longitude - b.longitude);

const names = [...new Set(kept.flatMap((s) => waves(s).map((c) => c.name)))];
if (names.length > 255) throw new Error(`${names.length} wave names do not fit a byte`);
const total = kept.reduce((n, s) => n + waves(s).length, 0);
const which = new Uint8Array(total), size = new Uint16Array(total), delay = new Uint16Array(total);
let k = 0;
for (const s of kept) for (const c of waves(s)) {
  which[k] = names.indexOf(c.name);
  size[k] = Math.round(c.amplitude * 1000);
  delay[k++] = Math.round((((c.phase % 360) + 360) % 360) * 100) % 36000;
}
const head = Buffer.from(JSON.stringify({
  from: PACKAGE, waves: names,
  // name, latitude, longitude, middle level (cm), number of waves, 1 for NOAA's own
  stations: kept.map((s) => [s.name, +s.latitude.toFixed(4), +s.longitude.toFixed(4), Math.round(middle(s) * 100), waves(s).length, s.license.type === 'public domain' ? 1 : 0]),
}));
const start = Buffer.alloc(8);
start.write('TIDE');
start.writeUInt32LE(head.length, 4);
const file = Buffer.concat([start, head, Buffer.from(which.buffer), Buffer.from(size.buffer), Buffer.from(delay.buffer)]);
writeFileSync(new URL('../../public/tides/stations.bin', import.meta.url), file);
console.log(`${kept.length} stations of ${usable.length}, ${total} waves of ${names.length} kinds, ${(file.length / 1024).toFixed(0)} kB`);
