// What the Rivers layer's two builders share (build.mjs, lines.mjs): asking the
// sources, keeping what was downloaded in the cache folder, and GEOGLOWS's
// table of how much land each piece of river drains.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const GEOGLOWS = 'https://geoglows-v2.s3.amazonaws.com';
export const BOX = [-141.1, 41.6, -52.5, 72];

export async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (res.status === 404) return null;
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

/** Reads parquet files, with readers installed only in the cache folder, so the app does not carry them. */
export async function parquet(cache) {
  const dir = resolve(cache, 'parquet');
  if (!existsSync(join(dir, 'node_modules/hyparquet-compressors'))) {
    mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['install', '--silent', '--no-save', '--ignore-scripts', '--prefix', dir, 'hyparquet@1', 'hyparquet-compressors@1'], { stdio: 'inherit' });
  }
  const { asyncBufferFromUrl, asyncBufferFromFile, parquetReadObjects } = await import(join(dir, 'node_modules/hyparquet/src/node.js'));
  const { compressors } = await import(join(dir, 'node_modules/hyparquet-compressors/src/index.js'));
  return async (from, columns) => parquetReadObjects({ file: /^https:/.test(from) ? await asyncBufferFromUrl({ url: from }) : await asyncBufferFromFile(from), columns, compressors });
}

/** GEOGLOWS's pieces of river round Canada: [id, into, land drained km², lat, lon]. */
export const reachesOf = (cache) => cached(cache, 'reaches.json', async () => {
  const table = await parquet(cache), read = (file, columns) => table(`${GEOGLOWS}/tables/${file}`, columns);
  const places = new Map();
  for (const r of await read('package-metadata-table.parquet', ['LINKNO', 'lat', 'lon'])) if (r.lon > BOX[0] - 1 && r.lon < BOX[2] + 1 && r.lat > BOX[1] - 1 && r.lat < BOX[3] + 1) places.set(Number(r.LINKNO), r);
  const out = [];
  for (const r of await read('v2-model-table.parquet', ['LINKNO', 'DSLINKNO', 'DSContArea'])) { const p = places.get(Number(r.LINKNO)); if (p) out.push([Number(r.LINKNO), Number(r.DSLINKNO), Math.round(Number(r.DSContArea) / 1e4) / 100, +p.lat.toFixed(4), +p.lon.toFixed(4)]); }
  return out;
});
