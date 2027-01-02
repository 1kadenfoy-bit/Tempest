// A lean reader for Open-Meteo's .om map files, on the library's own decoder
// (@openmeteo/file-reader, GPL-2.0, kept inside this seam).
//
// Why not the weather-map-layer reader: it fetches 64 kB blocks and reads
// variables one after another. A temperature profile needs about 30
// variables, which cost ~3.8 MB and ~12 s per hour that way (measured Nov 16).
// Small blocks and parallel reads fetch only the chunks the box touches.
import { LruBlockCache, OmDataType, type OmFileReader } from '@openmeteo/file-reader';
import { GridFactory, domainOptions } from '@openmeteo/weather-map-layer';
import { fill, planFor, readSpans, type CellPlan, type PlainGrid } from './icon-cells';
import type { NativeBox } from './index';
import { readIndex } from './file-index';
import { KeptPool } from './kept-blocks';
import { valuesIn, wideTurn } from './wide-turn';

/** 8 kB blocks: one compressed chunk of a small box is a few kB. */
const BLOCK = 8 * 1024;
const cache = new LruBlockCache(BLOCK, 4096);
/**
 * Wide boxes (the globe zoomed out, Dec 4, task 8) read most of a variable's
 * chunks: larger blocks then mean far fewer requests. Measured Dec 4 on the
 * build machine for a third of the Earth, GDPS's 10 m wind and gust: 8 kB
 * blocks, 212 requests, 1.7 MB, 12.9 s; 32 kB, 82 requests, 2.6 MB, 5.5 s;
 * 64 kB, 44 requests, 2.6 MB, 3.2 s. Kept apart, so close-in reads keep their
 * small blocks.
 */
const WIDE_BLOCK = 64 * 1024;
const wideCache = new LruBlockCache(WIDE_BLOCK, 512);
// One reader per file, keeping the file's size: the library keeps 64 by default,
// fewer than the steps of one pin's series (HRDPS 48, RDPS 84), so each new read
// of a series asked every file's size again (thousands of HEAD requests an hour,
// measured Nov 27). A reader is a few numbers; the blocks stay in `cache`,
// and on the phone between openings (kept-blocks.ts).
export const pool = new KeptPool({ backendOptions: { retries: 2, timeoutMs: 20_000 }, maxBackends: 1024 });
/**
 * Variables of one file read together. More than the six downloads that run at
 * once (kept-blocks.ts), so that pieces beside each other are asked for at the
 * same moment and come in one download.
 */
const PARALLEL = 64;

/** The starter library's description of a model (its grid), or an error for an unknown one. */
export function domainFor(model: string) {
  const domain = domainOptions.find((d) => d.value === model);
  if (!domain) throw new Error(`Unknown model ${model}`);
  return domain;
}

/** The model's cell ranges covering a box, with a small margin. */
export function coveringRanges(model: string, bbox: [number, number, number, number], pad = 0.05) {
  const [w, s, e, n] = bbox;
  return GridFactory.create(domainFor(model).grid).getCoveringRanges(s - pad, w - pad, n + pad, e + pad);
}

/**
 * Decimals the point API keeps for a variable (checked Nov 17, 2026):
 * temperatures and wind speeds to 0.1, humidity, heights and directions whole.
 * The map files keep more; rounding them the same way means the map files
 * and the point API give the same numbers, so online, offline and fallback
 * readings agree (a snow line once read 1,020 m from one and 1,030 m from the
 * other).
 */
export function pointApiDecimals(variable: string): number | null {
  if (/^(temperature|dew_point)_/.test(variable) || /^wind_(speed|gusts)_/.test(variable)) return 1;
  if (/^(relative_humidity|geopotential_height|wind_direction)_/.test(variable)) return 0;
  return null;
}

/** Round values in place as the point API does (unchanged for other variables). */
export function roundLikePointApi(variable: string, values: Float32Array): void {
  const d = pointApiDecimals(variable);
  if (d === null) return;
  const f = 10 ** d;
  for (let i = 0; i < values.length; i++) values[i] = Math.round(values[i]! * f) / f;
}

/**
 * A file's values in the app's units, in place. The files keep wind in m/s; the
 * app's vocabulary is km/h (checked Nov 17 against the point service, which
 * answers in km/h).
 */
function toAppUnits(variable: string, values: Float32Array): void {
  if (/^wind_(speed|gusts)_/.test(variable)) for (let i = 0; i < values.length; i++) values[i]! *= 3.6;
  roundLikePointApi(variable, values);
}

/** Run tasks with at most `limit` in flight. */
async function limited<T>(tasks: (() => Promise<T>)[], limit = PARALLEL): Promise<T[]> {
  const out = new Array<T>(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

/** Map files hold [y, x], or [y, x, time] with one time. */
const fileRanges = (child: OmFileReader, ranges: { start: number; end: number }[]) => (child.getDimensions().length === 3 ? [...ranges, { start: 0, end: 1 }] : ranges);

/** For a file of DWD's triangles (icon-cells.ts), how a box of the model's plain grid is filled from it; null for every other file. */
const planOf = (model: string, url: string, field: OmFileReader, ranges: { start: number; end: number }[]): Promise<CellPlan> | null =>
  planFor(url, field.getDimensions(), domainFor(model).grid as PlainGrid, ranges, (u, c, use) => pool.withReader(u, c, use), wideCache);

/** One field's values over a box. */
async function readField(model: string, url: string, field: OmFileReader, ranges: { start: number; end: number }[]): Promise<Float32Array> {
  const plan = await planOf(model, url, field, ranges);
  if (plan) return fill(await readSpans(field, plan.spans), plan.from);
  return (await field.read({ type: OmDataType.FloatArray, ranges: fileRanges(field, ranges) })) as Float32Array;
}

/** Download a variable's pieces into the block cache, without unpacking them. */
async function fetchOne(model: string, url: string, root: OmFileReader, variable: string, ranges: { start: number; end: number }[]): Promise<void> {
  const child = await root.getChildByName(variable);
  if (!child) return;
  try {
    const plan = await planOf(model, url, child, ranges);
    if (plan) await Promise.all(plan.spans.map((s) => child.readPrefetch({ ranges: [{ start: 0, end: 1 }, s] })));
    else await child.readPrefetch({ ranges: fileRanges(child, ranges) });
  } finally { child.dispose(); }
}

async function readOne(model: string, url: string, root: OmFileReader, variable: string, ranges: { start: number; end: number }[]): Promise<Float32Array> {
  const child = await root.getChildByName(variable);
  if (!child) return new Float32Array(0);
  try {
    // The reader makes this array for this read alone, so it is changed in place, not copied.
    const out = await readField(model, url, child, ranges);
    toAppUnits(variable, out);
    return out;
  } finally {
    child.dispose();
  }
}

/**
 * Read several variables over the same model cells from one step's file,
 * in parallel. Plain (instantaneous) variables only: amounts need the
 * library's per-step conversion and go through readNativeBox.
 */
export async function readBoxFast(model: string, fileUrl: string, variables: string[], ranges: { start: number; end: number }[]): Promise<NativeBox> {
  const values: Record<string, Float32Array> = {};
  await pool.withReader(fileUrl, cache, async (root) => {
    await readIndex(model, root, variables);
    const got = await limited(variables.map((v) => () => readOne(model, fileUrl, root, v, ranges)));
    variables.forEach((v, i) => { values[v] = got[i]!; });
  });
  return { model, ranges, values };
}

/** The one cell of a model nearest to a place, as `nearest` finds it among those around; null outside the model's grid. */
export function placeCell(model: string, lat: number, lon: number): { start: number; end: number }[] | null {
  const ranges = coveringRanges(model, [lon, lat, lon, lat], 0.03), [rows, columns] = ranges;
  const wide = columns!.end - columns!.start, cells = Math.max(0, rows!.end - rows!.start) * Math.max(0, wide);
  const at = cells ? GridFactory.create(domainFor(model).grid, ranges).getInterpolatedValue(Float32Array.from({ length: cells }, (_, k) => k), lat, lon, 'nearest') : NaN;
  if (!Number.isInteger(at)) return null;
  const y = rows!.start + Math.floor(at / wide), x = columns!.start + (at % wide);
  return [{ start: y, end: y + 1 }, { start: x, end: x + 1 }];
}

/** What the ground files hold for sea. */
const SEA = -999;
/** The name readGround gives its values. */
export const GROUND = 'ground';
/**
 * The height of a model's own ground (m; sea is 0) over its cells, from a
 * file that holds this one field: the file is the field, not a list of them.
 */
export async function readGround(model: string, fileUrl: string, ranges: { start: number; end: number }[], wide = false): Promise<NativeBox> {
  const got = await pool.withReader(fileUrl, wide ? wideCache : cache, (root) => readField(model, fileUrl, root, ranges));
  return { model, ranges, values: { [GROUND]: got.map((v) => (v <= SEA ? 0 : v)) } };
}

/**
 * readBoxFast for a wide box (the globe zoomed out), handed to `use`: the
 * pieces are downloaded in large blocks as soon as asked, then the file waits
 * its turn (wide-turn.ts) to be unpacked, a variable at a time, and used. The
 * next file starts when `use` ends, so `use` must not keep the box.
 */
export function readWideBox<T>(model: string, fileUrl: string, variables: string[], ranges: { start: number; end: number }[], use: (box: NativeBox) => Promise<T>): Promise<T> {
  return pool.withReader(fileUrl, wideCache, async (root) => {
    await Promise.all(variables.map((v) => fetchOne(model, fileUrl, root, v, ranges)));
    return wideTurn(valuesIn(ranges, variables.length), async () => {
      const values: Record<string, Float32Array> = {};
      for (const v of variables) values[v] = await readOne(model, fileUrl, root, v, ranges);
      return use({ model, ranges, values });
    });
  });
}

/**
 * Values at places far apart from one step's file: each place's nearest model
 * cell only, never the cells between them, so a view several hundred
 * kilometres wide costs about what a close one does. The same cell and
 * rounding as readBoxFast with sampleNative; NaN outside the model's grid.
 * In large blocks: measured Dec 23, 2026 on the build machine for 25 places
 * over western Canada, 28 variables of HRDPS: 16 kB, 516 requests, 8.5 MB,
 * 29 s; 32 kB, 297, 9.7 MB, 17 s; 64 kB, 165, 10.8 MB, 10 s.
 */
export async function readPlaces(model: string, fileUrl: string, variables: string[], places: readonly { lat: number; lon: number }[]): Promise<Record<string, Float32Array>> {
  const cells = places.map((p) => {
    const ranges = coveringRanges(model, [p.lon, p.lat, p.lon, p.lat], 0.03);
    return ranges.every((r) => r.end > r.start) ? { ...p, ranges, grid: GridFactory.create(domainFor(model).grid, ranges) } : null;
  });
  const values: Record<string, Float32Array> = {};
  await pool.withReader(fileUrl, wideCache, async (root) => {
    await readIndex(model, root, variables);
    await limited(variables.map((v) => async () => {
      const out = new Float32Array(places.length).fill(NaN);
      await Promise.all(cells.map(async (c, i) => {
        if (!c) return;
        const src = await readOne(model, fileUrl, root, v, c.ranges);
        if (src.length) out[i] = c.grid.getInterpolatedValue(src, c.lat, c.lon, 'nearest');
      }));
      values[v] = out;
    }), PARALLEL);
  });
  return values;
}

/** A box's value at a place: its nearest model cell. */
export const cellAtPlace = (box: NativeBox, variable: string, lat: number, lon: number): number =>
  GridFactory.create(domainFor(box.model).grid, box.ranges).getInterpolatedValue(box.values[variable]!, lat, lon, 'nearest');

/**
 * Values at one point from many steps' files: the nearest model cell, as the
 * starter library's reader gives (sampleNative), but with small blocks and in parallel.
 * The library's per-hour conversion divides by the step length, so with
 * hourly files the stored values are the same (checked Nov 17).
 */
export async function readPointFast(model: string, fileUrls: string[], variables: string[], lat: number, lon: number): Promise<Record<string, number[]>> {
  const ranges = coveringRanges(model, [lon, lat, lon, lat], 0.03);
  const grid = GridFactory.create(domainFor(model).grid, ranges);
  const out: Record<string, number[]> = Object.fromEntries(variables.map((v) => [v, new Array<number>(fileUrls.length).fill(NaN)]));
  await limited(fileUrls.map((url, i) => async () => {
    const box = await readBoxFast(model, url, variables, ranges);
    for (const v of variables) {
      const src = box.values[v];
      out[v]![i] = src && src.length ? grid.getInterpolatedValue(src, lat, lon, 'nearest') : NaN;
    }
  }), 4);
  return out;
}

/** A stretch of a file that keeps a model's hours together: its steps `from` up to `to`, which are the wanted ones from `at` on. */
export interface HoursPart { url: string; from: number; to: number; at: number }

/**
 * Several variables over the same model cells for `count` steps, from files
 * that keep a model's hours together, one variable a file ([y, x, time]):
 * each variable's steps, in the cell order, units and rounding of readBoxFast.
 * Needs a few small downloads a variable, where the files by hour take two for
 * every variable and hour. `written`: told when each file was written.
 */
export async function readHoursBox(model: string, parts: (variable: string) => readonly HoursPart[], count: number, variables: readonly string[], ranges: { start: number; end: number }[], written: (at: number) => void): Promise<Record<string, Float32Array[]>> {
  const cells = ranges.reduce((n, r) => n * (r.end - r.start), 1), blocks = cells > 400 ? wideCache : cache;
  const out: Record<string, Float32Array[]> = {};
  await limited(variables.map((v) => async () => {
    const steps = Array.from({ length: count }, () => new Float32Array(cells).fill(NaN));
    await Promise.all(parts(v).map((p) => pool.withReader(p.url, blocks, async (root) => {
      written(pool.writtenAt(p.url));
      const n = p.to - p.from, got = (await root.read({ type: OmDataType.FloatArray, ranges: [...ranges, { start: p.from, end: p.to }] })) as Float32Array;
      toAppUnits(v, got);
      for (let i = 0; i < n; i++) { const to = steps[p.at + i]!; for (let c = 0; c < cells; c++) to[c] = got[c * n + i]!; }
    })));
    out[v] = steps;
  }));
  return out;
}

/**
 * The model cells a box's values hold, in the same order as readBoxFast's
 * arrays: their centres, so a source that answers by place (the point API,
 * nearest cell) can fill the same box.
 */
export function cellCentres(model: string, ranges: { start: number; end: number }[]): { lat: number; lon: number }[] {
  const grid = GridFactory.create(domainFor(model).grid, ranges);
  const out: { lat: number; lon: number }[] = [];
  grid.forEachPoint((p) => { out[p.index] = { lat: p.lat, lon: p.lon }; });
  return out;
}

/**
 * Values at one place from files that keep a model's times together (Open-Meteo's
 * `data/<model>/<variable>/chunk_<n>.om`, [y, x, time]): one small read gives
 * two weeks. The nearest cell with values, within `reach` cells of the place's
 * own; empty where there is none (land, for an ocean model). For models on a
 * plain latitude/longitude grid.
 */
export async function readTimesAt(model: string, fileUrls: readonly string[], lat: number, lon: number, reach: number): Promise<Float32Array[]> {
  const grid = domainFor(model).grid;
  if (grid.type !== 'regular') throw new Error(`${model}: not on a plain grid`);
  const { latMin = -90, lonMin = -180, dx = 1, dy = 1 } = grid;
  const y = Math.round((lat - latMin) / dy), x = Math.round((lon - lonMin) / dx), narrow = Math.cos((lat * Math.PI) / 180);
  const cells: { y: number; x: number; far: number }[] = [];
  for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) if (y + b >= 0 && y + b < grid.ny) cells.push({ y: y + b, x: (((x + a) % grid.nx) + grid.nx) % grid.nx, far: Math.hypot(b, a * narrow) });
  cells.sort((a, b) => a.far - b.far);
  const at = (url: string, c: { y: number; x: number }) => pool.withReader(url, cache, (root) => {
    const times = root.getDimensions()[2];
    if (!times) throw new Error(`${url}: no times`);
    return root.read({ type: OmDataType.FloatArray, ranges: [{ start: c.y, end: c.y + 1 }, { start: c.x, end: c.x + 1 }, { start: 0, end: times }] }) as Promise<Float32Array>;
  });
  for (const c of cells) {
    const first = await at(fileUrls[0]!, c);
    if (first.some((v) => Number.isFinite(v))) return [first, ...await Promise.all(fileUrls.slice(1).map((u) => at(u, c)))];
  }
  return [];
}
