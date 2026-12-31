// What the Rivers layer's two builders share (build.mjs, lines.mjs): asking the
// sources, keeping what was downloaded in the cache folder, and GEOGLOWS's
// table of how much land each piece of river drains.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const GEOGLOWS = 'https://geoglows-v2.s3.amazonaws.com';
export const BOX = [-141.1, 41.6, -52.5, 72];
export const US_BOX = [-180, 18.5, -66, 71.7];

export async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (res.status === 404) return null;
      // Asked too much of the server: it is left alone for as long as it says, or five minutes.
      if (res.status === 429) { attempt--; await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 300) * 1000)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : as === 'head' ? true : Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
export async function cached(cache, file, make) {
  const at = join(cache, file);
  if (!existsSync(at)) writeFileSync(at, JSON.stringify(await make()));
  return JSON.parse(readFileSync(at, 'utf8'));
}
export async function each(list, atOnce, work) {
  const queue = [...list.entries()], out = new Array(list.length);
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) { const [k, x] = queue.shift(); out[k] = await work(x); } }));
  return out;
}

/** A reader kept only in the cache folder, so the app does not carry it. */
function tool(cache, folder, ...packages) {
  const dir = resolve(cache, folder);
  if (!existsSync(join(dir, 'node_modules', packages.at(-1).split('@')[0]))) {
    mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['install', '--silent', '--no-save', '--ignore-scripts', '--prefix', dir, ...packages], { stdio: 'inherit' });
  }
  return join(dir, 'node_modules');
}

/** Reads parquet files. */
export async function parquet(cache) {
  const dir = tool(cache, 'parquet', 'hyparquet@1', 'hyparquet-compressors@1');
  const { asyncBufferFromUrl, asyncBufferFromFile, parquetReadObjects } = await import(join(dir, 'hyparquet/src/node.js'));
  const { compressors } = await import(join(dir, 'hyparquet-compressors/src/index.js'));
  return async (from, columns) => parquetReadObjects({ file: /^https:/.test(from) ? await asyncBufferFromUrl({ url: from }) : await asyncBufferFromFile(from), columns, compressors });
}

/** GEOGLOWS's pieces of river in a box round a country: [id, into, land drained km², lat, lon]. Each country has its own cache folder. */
export const reachesOf = (cache, box = BOX) => cached(cache, 'reaches.json', async () => {
  const table = await parquet(cache), read = (file, columns) => table(`${GEOGLOWS}/tables/${file}`, columns);
  const places = new Map();
  for (const r of await read('package-metadata-table.parquet', ['LINKNO', 'lat', 'lon'])) if (r.lon > box[0] - 1 && r.lon < box[2] + 1 && r.lat > box[1] - 1 && r.lat < box[3] + 1) places.set(Number(r.LINKNO), r);
  const out = [];
  for (const r of await read('v2-model-table.parquet', ['LINKNO', 'DSLINKNO', 'DSContArea'])) { const p = places.get(Number(r.LINKNO)); if (p) out.push([Number(r.LINKNO), Number(r.DSLINKNO), Math.round(Number(r.DSContArea) / 1e4) / 100, +p.lat.toFixed(4), +p.lon.toFixed(4)]); }
  return out;
});

/** Years of GEOGLOWS's past flows the usual flow is the mean of, counted from 1940: 1990 to 2022, every fourth. */
const YEARS = [50, 54, 58, 62, 66, 70, 74, 78, 82];
/** BC and a little round it: [w, s, e, n]. */
const NEAR_BC = [-140.5, 47, -113, 61];
/** The usual flow (m³/s, a year's mean) of pieces of river by id, from GEOGLOWS's model of past weather. */
async function usualFlows(cache, ids) {
  const { Blosc } = await import(join(tool(cache, 'zarr', 'numcodecs@0.3'), 'numcodecs/dist/index.js')), blosc = Blosc.fromConfig({ id: 'blosc' });
  const open = async (part) => { const b = await blosc.decode(new Uint8Array(await get(`${GEOGLOWS}/retrospective/yearly-timesteps.zarr/${part}`, 'bytes'))); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const PART = 2_500_000, place = new Map([...new Int32Array(await open('river_id/0'))].map((id, i) => [id, i]));
  const at = ids.map((id) => place.get(id) ?? -1), sums = new Float64Array(ids.length), parts = [...new Set(at.filter((p) => p >= 0).map((p) => Math.floor(p / PART)))];
  await each(YEARS.flatMap((y) => parts.map((p) => [y, p])), 4, async ([y, p]) => {
    const q = new Float32Array(await open(`Q/${y}.${p}`));
    at.forEach((a, i) => { if (a >= 0 && Math.floor(a / PART) === p) sums[i] += q[a % PART] / YEARS.length; });
  });
  return [...sums].map((v, i) => (at[i] < 0 ? 0 : +v.toPrecision(4)));
}
/** The usual flow of each of `reaches` (reachesOf), in their order. */
export const meansOf = (cache, reaches) => cached(cache, 'means.json', () => usualFlows(cache, reaches.map((r) => r[0])));
/** How much water the land above each of GEOGLOWS's pieces of river round BC yields: [lat, lon, land km², m³/s for each km²]. */
export const yieldsOf = (cache) => cached(cache, 'yields.json', async () => {
  const mine = (await reachesOf(cache)).filter(([, , area, lat, lon]) => area > 0 && lon > NEAR_BC[0] && lat > NEAR_BC[1] && lon < NEAR_BC[2] && lat < NEAR_BC[3]);
  const flows = await usualFlows(cache, mine.map((r) => r[0]));
  return mine.map(([, , area, lat, lon], i) => [lat, lon, area, +(flows[i] / area).toPrecision(4)]).filter((r) => r[3] > 0);
});
