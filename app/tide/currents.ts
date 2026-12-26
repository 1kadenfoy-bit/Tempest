// The currents as the Tides layer asks for them, over a piece of the map and at
// a place: ECCC's forecasts where they reach (the finest first), and the world
// forecast for the rest of the sea and for the hours past them. Online only.
import { CURRENT_MODELS, fetchSeaGrid, fetchSeaPoint, fetchSeaRun, type CurrentModel, type SeaRun } from '../../adapters/eccc-geomet/sea';
import { fetchOceanCurrents, fetchOceanFlow, fetchOceanLevel, fetchOceanRun, OCEAN_STEP, source as ocean } from '../../adapters/openmeteo-maps/ocean';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { MAP_LAT } from '../../core/geo/grid-request';
import { gridLean, layOver, toEarth, turnToEarth, type Currents } from '../../core/tide/currents';
import { spread } from '../../core/tide/map';
import { finer, joined, type Series } from '../../core/tide/series';
import type { FlowSource } from '../../core/tide/state';
import { fewAtATime, Kept } from './kept';
import { covers } from './sea';

const H = 3_600_000, RUN_FRESH = 20 * 60_000, AT_ONCE = 5;
const runs = new Kept<SeaRun>(RUN_FRESH, 6), oceanRuns = new Kept<RunMetadata>(RUN_FRESH, 1);
const pieces = new Kept<Currents>(6 * H, 60);
const places = new Kept<Flow>(12 * H, 8), levels = new Kept<Series>(12 * H, 8);

const runOf = (m: CurrentModel): Promise<SeaRun | null> => runs.ask(m.x, () => fetchSeaRun(m.x));
export const heldRun = (id: CurrentModel['id']): SeaRun | null => runs.held(CURRENT_MODELS.find((m) => m.id === id)!.x);
const oceanRun = (): Promise<RunMetadata | null> => oceanRuns.ask('world currents', () => fetchOceanRun());
export const heldOceanRun = (): RunMetadata | null => oceanRuns.held('world currents');
/** Why the last ask failed, or null. */
export const flowFailure = (): string | null => runs.failure ?? oceanRuns.failure ?? places.failure ?? pieces.failure;

type Box = readonly [number, number, number, number];
const meet = (a: Box, b: Box): [number, number, number, number] | null => {
  const m: [number, number, number, number] = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return m[0] < m[2] - 0.02 && m[1] < m[3] - 0.02 ? m : null;
};
const inside = (a: Box, b: Box) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];

/** East of here the Salish Sea forecast holds all the sea there is; west of it, only part. */
const SALISH_ALONE: Box = [-124.2, 47, -121.11, 50.99];
/** The Salish Sea is left out of pieces wider than this (degrees): a few points there. */
const SALISH_WIDTH = 12;

/** The forecasts a piece of the map needs, the finest first; `world`: the world's too. */
export function forecastsFor(box: Box): { models: CurrentModel[]; world: boolean } {
  const near = CURRENT_MODELS.filter((m) => m.id !== 'arctic' && meet(box, m.box) && (m.id !== 'salish' || box[2] - box[0] <= SALISH_WIDTH));
  if (inside(box, SALISH_ALONE)) return { models: near.filter((m) => m.id === 'salish'), world: false };
  if (near.some((m) => m.id !== 'salish' && inside(box, m.box))) return { models: near, world: false };
  return { models: [...near, ...CURRENT_MODELS.filter((m) => m.id === 'arctic' && meet(box, m.box))], world: true };
}

/** Squares across a piece, at most. */
const MOST = 260;
const size = (b: Box, step: readonly [number, number], most: number): [number, number] => [
  Math.min(most, Math.max(2, Math.round((b[2] - b[0]) / step[0]))), Math.min(most, Math.max(2, Math.round((b[3] - b[1]) / step[1])))];
/** Coasts are filled this many squares inland: the forecasts' coasts are cut in steps, the map's is not. */
const FILL = { salish: 2, other: 1 };
function filled(f: Currents, rounds: number): Currents {
  const { bbox, nx, ny } = f;
  return { bbox, nx, ny, east: spread({ bbox, nx, ny, values: f.east }, rounds).values, north: spread({ bbox, nx, ny, values: f.north }, rounds).values };
}

async function regional(m: CurrentModel, box: Box, step: readonly [number, number], most: number, t: Date): Promise<Currents | null> {
  const run = await runOf(m), b = meet(box, m.box);
  if (!b || !covers(run, t)) return null;
  const [nx, ny] = size(b, [Math.max(step[0], m.step[0]), Math.max(step[1], m.step[1])], most);
  const [u, v] = await Promise.all([m.x, m.y].map((l) => fetchSeaGrid(l, b, nx, ny, t)));
  if (!u || !v || u.nx !== v.nx || u.ny !== v.ny) throw new Error(`${m.name}: its two parts do not match`);
  const f: Currents = { bbox: u.bbox, nx: u.nx, ny: u.ny, east: u.values, north: v.values };
  return filled(m.pole ? turnToEarth(f, m.pole) : f, m.id === 'salish' ? FILL.salish : FILL.other);
}
async function world(box: Box, step: readonly [number, number], most: number, t: Date): Promise<Currents | null> {
  const run = await oceanRun(), hour = run?.validTimes.some((x) => x.getTime() === t.getTime());
  if (!run || !hour) return null;
  const [nx, ny] = size(box, [Math.max(step[0], OCEAN_STEP), Math.max(step[1], OCEAN_STEP)], most);
  return filled(await fetchOceanCurrents(run, t, [...box], nx, ny), FILL.other);
}

const keyOf = (box: Box, t: Date, most: number) => `${box.join(',')}|${most}|${t.getTime()}`;
/** Pieces one of whose forecasts did not come: shown, and asked for again. */
const partly = new Set<string>();
async function made(box: Box, t: Date, most: number, key: string): Promise<Currents> {
  const need = forecastsFor(box), step = need.models[0]?.step ?? [OCEAN_STEP, OCEAN_STEP], [nx, ny] = size(box, step, most);
  const own: readonly [number, number] = [(box[2] - box[0]) / nx, (box[3] - box[1]) / ny];
  let failed: unknown = null;
  const ask = (p: Promise<Currents | null>) => p.catch((err: unknown) => { failed = err; console.warn('tides: a forecast of the currents is unavailable', err); return null; });
  const some = await Promise.all(need.models.map((m) => ask(regional(m, box, own, most, t))));
  // Past ECCC's two days, the world's has the whole piece.
  const rest = need.world || !some.some((p) => p) ? await ask(world(box, own, most, t)) : null;
  const parts = [...some, rest].filter((p) => p !== null);
  if (!parts.length) throw failed ?? new Error('no forecast of the currents for this hour');
  if (failed) partly.add(key); else partly.delete(key);
  return layOver(box, nx, ny, parts);
}

export async function currentsAt(box: Box, t: Date, most = MOST): Promise<Currents | null> {
  const key = keyOf(box, t, most);
  if (partly.has(key)) pieces.stale(key);
  return pieces.ask(key, () => made(box, t, most, key));
}
export const heldCurrents = (box: Box, t: Date, most = MOST): Currents | null => pieces.held(keyOf(box, t, most));

// ---- what stands in while a view's own currents are on their way

/** The seas round Canada in squares of about a degree. */
const ROUND_CANADA: Box = [-180, 40, -35, 84], COARSE = 130;
let around: { box: Box; t: number } | null = null;
/** Reads what a map that zooms out or is dragged from here will first need: a wide piece round it, and all of Canada's seas. */
export async function readAround(view: Box, t: Date): Promise<void> {
  const [w, s, e, n] = view, x = (e - w) * 1.5, y = (n - s) * 1.5;
  const box: Box = [Math.max(-180, Math.floor(w - x)), Math.max(-80, Math.floor(s - y)), Math.min(180, Math.ceil(e + x)), Math.min(MAP_LAT, Math.ceil(n + y))];
  if (box[0] < box[2] && box[2] - box[0] < 90 && await currentsAt(box, t, COARSE)) around = { box, t: t.getTime() };
  await currentsAt(ROUND_CANADA, t, COARSE);
}
/** A piece put together from what is held for that hour, coarser than its own; null where nothing is. */
export function standIn(box: Box, t: Date): Currents | null {
  const parts = [around?.t === t.getTime() ? heldCurrents(around.box, t, COARSE) : null, heldCurrents(ROUND_CANADA, t, COARSE)].filter((p) => p !== null).filter((p) => meet(box, p.bbox));
  return parts.length ? layOver(box, COARSE, COARSE, parts) : null;
}

// ---- at a place

export interface Flow { east: Series; north: Series; of: FlowSource }
const BACK = 26 * H;

/**
 * The current at a place, hour by hour (m/s, towards the east and north): from
 * the finest of ECCC's forecasts with water there, and the world's before and
 * after it; null where none has water. The hours round now come first, and are
 * handed to `soon` while the rest is on its way.
 */
export async function flowAt(lat: number, lon: number, soon: (f: Flow) => void): Promise<Flow | 'none' | null> {
  const key = `current at the pin|${lat.toFixed(4)},${lon.toFixed(4)}`;
  let none = false;
  const got = await places.ask(key, async () => {
    const [near, run] = await Promise.all([finestAt(lat, lon), oceanRun()]);
    // The straits of the Salish Sea are narrower than the world forecast's squares.
    const far = run && near?.m.id !== 'salish' ? await fetchOceanFlow(run, lat, lon, Date.now() - BACK).catch((err: unknown) => { if (!near) throw err; console.warn('tides: the world currents are unavailable', err); return null; }) : null;
    if (!near && !far) {
      if (!run) throw new Error('the world forecast did not answer');
      none = true;
      throw new Error('no water in the forecasts here');
    }
    const past = far && run ? { name: ocean.name, short: 'Mercator', km: ocean.gridKm, run: run.referenceTime } : null;
    if (!near) return { ...far!, of: { first: past!, then: null } };
    const of: FlowSource = { first: { name: near.m.name, short: near.m.short, km: near.m.km, run: near.run.run }, then: past };
    const whole = (f: { east: Series; north: Series }): Flow => ({ east: joined(f.east, far?.east ?? null), north: joined(f.north, far?.north ?? null), of });
    return whole(await readHours(near.m, near.run, lat, lon, (f) => soon({ ...f, of })));
  });
  return got ?? (none ? 'none' : null);
}

async function finestAt(lat: number, lon: number): Promise<{ m: CurrentModel; run: SeaRun } | null> {
  const here = CURRENT_MODELS.filter((m) => lon >= m.box[0] && lon <= m.box[2] && lat >= m.box[1] && lat <= m.box[3]);
  const got = await Promise.all(here.map(async (m) => {
    const run = await runOf(m);
    return run && Number.isFinite(await fetchSeaPoint(m.x, lat, lon, run.from).catch(() => NaN)) ? { m, run } : null;
  }));
  return got.find((g) => g !== null) ?? null;
}

async function readHours(m: CurrentModel, r: SeaRun, lat: number, lon: number, soon: (f: { east: Series; north: Series }) => void): Promise<{ east: Series; north: Series }> {
  const count = Math.round((r.to.getTime() - r.from.getTime()) / H) + 1, hours = Array.from({ length: count }, (_, k) => k), at = (k: number) => new Date(r.from.getTime() + k * H);
  const east = new Array<number>(count).fill(NaN), north = new Array<number>(count).fill(NaN), lean = m.pole ? gridLean(lat, lon, m.pole) : 0;
  const now = Date.now(), near = (k: number) => at(k).getTime() > now - 4 * H && at(k).getTime() < now + 13 * H;
  const read = (list: number[]) => fewAtATime(list, AT_ONCE, async (k) => {
    const [x, y] = await Promise.all([m.x, m.y].map((l) => fetchSeaPoint(l, lat, lon, at(k)).catch(() => NaN)));
    const v = toEarth(x!, y!, lean);
    east[k] = v.east; north[k] = v.north;
  });
  const series = (values: number[]): Series => ({ from: r.from.getTime(), step: H, values: [...values] });
  await read(hours.filter(near));
  soon({ east: series(east), north: series(north) });
  await read(hours.filter((k) => !near(k)));
  return { east: series(east), north: series(north) };
}

/** Days before now that the open sea's middle level is taken over, with the days ahead. */
const LEVEL_BACK = 15 * 24 * H;
/** The sea's level at a place far from any tide station, tide and weather together, every 10 minutes; `none` on land; null when it did not come. */
export async function openLevelAt(lat: number, lon: number): Promise<{ level: Series; run: Date } | 'none' | null> {
  const run = await oceanRun();
  if (!run) return null;
  let none = false;
  const level = await levels.ask(`level of the open sea|${run.referenceTime.getTime()}|${lat.toFixed(3)},${lon.toFixed(3)}`, async () => {
    const got = await fetchOceanLevel(run, lat, lon, Date.now() - LEVEL_BACK);
    if (!got) { none = true; throw new Error('no open sea here'); }
    return finer(got, 6);
  });
  return level ? { level, run: run.referenceTime } : none ? 'none' : null;
}
