// Snow on the ground from the models' map files (HRDPS for its two days, then
// GFS), for the two that need it: the Sun layer's reflected light
// (app/sun/sun.ts) and the snow drawn on the map's mountains (app/map/snow.ts).
// Read once per day, at noon, and kept in memory per box.
import type { GridRequest } from '../../core/geo/grid-request';
import { dayKey } from '../../core/sun/state';
import { areaContains, coverage, type Area } from '../../core/sources/area';
import { modelArea } from '../../adapters/openmeteo-maps/catalogue';
import * as uv from '../../adapters/openmeteo-maps/uv';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import type { Mosaic } from '../map/elevation';
import { latestRun } from '../data/latest-run';

/** How long a run's list is trusted before it is asked for again. */
const RUN_TTL = 30 * 60_000;
/** Boxes kept in memory. */
const KEPT = 24;

/** A run's list, asked for once and again after RUN_TTL; the last one stays while the source does not answer. */
function runs(ask: () => Promise<RunMetadata>, what: string): () => Promise<RunMetadata | null> {
  let run: RunMetadata | null = null;
  let at = 0;
  let asking: Promise<RunMetadata | null> | null = null;
  return () => {
    if (run && Date.now() - at < RUN_TTL) return Promise.resolve(run);
    asking ??= ask()
      .then((got) => { run = got; at = Date.now(); return run; })
      .catch((err) => { console.warn(`${what} snow run unavailable`, err); return run; })
      .finally(() => { asking = null; });
    return asking;
  };
}
// The forecast reads HRDPS's list too: the one it has serves here.
const nearRun = runs(() => latestRun(uv.SNOW_NEAR_MODEL, () => uv.fetchSnowRun()), 'HRDPS');
const farRun = runs(() => uv.fetchUvRun(), 'GFS');

/** Noon of the day holding t, moved into the run's hours. */
function noonStep(r: RunMetadata, t: Date): Date | null {
  const noon = new Date(new Date(dayKey(t)).getTime() + 12 * 3_600_000);
  const first = r.validTimes[0];
  if (!first) return null;
  return uv.stepFor(r, noon.getTime() < first.getTime() ? first : noon);
}

export interface SnowDepths {
  /** Metres of snow at each cell, rows south to north; NaN where no model reaches. */
  depths: Float32Array;
  /** The model or models it came from. */
  model: string;
  /** The hour the depths stand for. */
  at: Date;
}

/** Depths at a time, and what they change by between two others (metres); NaN where no model reaches. */
export interface SnowSpan { depths: Float32Array; change: Float32Array }

/** Single hours read for the wide map, kept in memory. */
const steps = new Map<string, Promise<Float32Array>>();
/** Hours between a model's runs. */
const RUN_EVERY = 6 * 3_600_000;

/** The newest run that holds the hour x: the latest itself, or for an hour before it an earlier one, whose files stay up for days and list the same hours after their start. */
export function runHolding(latest: RunMetadata, x: Date): RunMetadata {
  const back = Math.max(0, Math.ceil((latest.validTimes[0]!.getTime() - x.getTime()) / RUN_EVERY)) * RUN_EVERY;
  if (!back) return latest;
  return { ...latest, referenceTime: new Date(latest.referenceTime.getTime() - back), validTimes: latest.validTimes.map((v) => new Date(v.getTime() - back)) };
}

let hrdpsArea: Area | null = null;
/** The cells of a grid past HRDPS's slanted edge, where its files give 0 rather than a gap; null when there are none. */
function outsideNear(req: GridRequest): Uint8Array | null {
  const area = hrdpsArea ??= modelArea(uv.SNOW_NEAR_MODEL, 'HRDPS');
  if (coverage(area, req.bbox) === 1) return null;
  const [w, s, e, n] = req.bbox, out = new Uint8Array(req.nx * req.ny);
  for (let j = 0; j < req.ny; j++) for (let i = 0; i < req.nx; i++) {
    if (!areaContains(area, w + ((i + 0.5) / req.nx) * (e - w), s + ((j + 0.5) / req.ny) * (n - s))) out[j * req.nx + i] = 1;
  }
  return out;
}

/**
 * A model's own snow over a grid at a time, and its change from one time to another: HRDPS within its two days, and
 * GFS after them and where HRDPS's area ends. Both ends of the change come from one run, so a new run's fresh start never counts as snow. Null with neither.
 */
export async function snowSpan(t: Date, from: Date, to: Date, req: GridRequest): Promise<SnowSpan | null> {
  const [near, far] = await Promise.all([nearRun(), farRun()]);
  let had: SnowSpan | null = null;
  for (const latest of [near, far]) {
    if (!latest?.validTimes.length) continue;
    const across = runHolding(latest, from);
    const ends = (r: RunMetadata) => r.validTimes.at(-1)!;
    if (latest === near && far && (t > ends(latest) || to > ends(across))) continue;
    const read = (r: RunMetadata, x: Date) => {
      const step = x >= ends(r) ? ends(r) : uv.stepFor(r, x) ?? ends(r), key = `${r.model}|${r.referenceTime.toISOString()}|${step.toISOString()}|${req.key}`;
      let hour = steps.get(key);
      if (!hour) {
        steps.set(key, hour = uv.fetchSnowField(r, step, req).then((f) => Float32Array.from(f.values.snow_depth ?? [])));
        hour.catch(() => steps.delete(key));
        if (steps.size > KEPT) steps.delete(steps.keys().next().value!);
      }
      return hour;
    };
    try {
      const [found, a, b] = await Promise.all([read(runHolding(latest, t), t), read(across, from), read(across, to)]);
      if (!found.length) continue;
      const beyond = latest === near ? outsideNear(req) : null;
      const depths = beyond ? found.map((v, i) => (beyond[i] ? NaN : v)) : found, change = b.map((v, i) => (beyond?.[i] ? NaN : v - a[i]!));
      if (!depths.some(Number.isFinite)) continue;
      if (had) {
        const first: SnowSpan = had;
        had = { depths: first.depths.map((v, i) => (Number.isFinite(v) ? v : depths[i]!)), change: first.change.map((v, i) => (Number.isFinite(v) ? v : change[i]!)) };
      } else had = { depths, change };
      if (had.depths.every(Number.isFinite)) break;
    } catch (err) { console.warn('no snow for the wide map', err); }
  }
  return had;
}

const kept = new Map<string, Promise<SnowDepths | null>>();

/**
 * Snow depths over a grid for the day holding t: HRDPS within its two days,
 * GFS's own beyond them and where HRDPS's area ends. Null with neither.
 */
export function snowDepths(t: Date, req: GridRequest): Promise<SnowDepths | null> {
  const key = `${dayKey(t)}|${req.key}|${req.nx}x${req.ny}`;
  const had = kept.get(key);
  if (had) return had;
  const p = read(t, req).catch((err) => { console.warn('no snow depth', err); return null; });
  void p.then((got) => { if (!got) kept.delete(key); });
  kept.set(key, p);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return p;
}

/** GFS's own depths alone, over a grid for the day holding t: one small read for a whole country. Null when it does not answer. */
export async function wideSnowDepths(t: Date, req: GridRequest): Promise<Float32Array | null> {
  const run = await farRun(), step = run && noonStep(run, t);
  if (!run || !step) return null;
  return Float32Array.from((await uv.fetchSnowField(run, step, req)).values.snow_depth ?? []);
}

async function read(t: Date, req: GridRequest): Promise<SnowDepths | null> {
  const [near, far] = await Promise.all([nearRun(), farRun()]);
  let depths: Float32Array | null = null;
  let model = '';
  let at = t;
  const nearStep = near ? noonStep(near, t) : null;
  if (near && nearStep) {
    const f = await uv.fetchSnowField(near, nearStep, req).catch(() => null);
    if (f?.values.snow_depth) { depths = Float32Array.from(f.values.snow_depth); model = 'HRDPS'; at = nearStep; }
  }
  const gaps = !depths || depths.some((d) => !Number.isFinite(d));
  const farStep = far ? noonStep(far, t) : null;
  if (gaps && far && farStep) {
    const f = await uv.fetchSnowField(far, farStep, req).catch(() => null);
    const g = f?.values.snow_depth;
    if (g) {
      if (!depths) { depths = Float32Array.from(g); model = 'GFS'; at = farStep; }
      else { for (let i = 0; i < depths.length; i++) if (!Number.isFinite(depths[i]!)) depths[i] = g[i]!; model = 'HRDPS and GFS'; }
    }
  }
  return depths ? { depths, model, at } : null;
}

/** Places read each way for the average of a square of ground. */
const ACROSS = 4;

/**
 * The terrain at each cell's middle of a grid (rows south to north, as the fields), sea as 0. With `km`, the average
 * over a square that wide instead: what a model's own cell stands for.
 */
export function heightsOn(m: Mosaic, req: GridRequest, km = 0): Float32Array {
  const [w, s, e, n] = req.bbox;
  const [kx, ky] = cellKm(req);
  // Offsets from the middle, in cells.
  const steps = km > 0 ? Array.from({ length: ACROSS }, (_, k) => ((k + 0.5) / ACROSS - 0.5) * km) : [0];
  const column = (i: number) => {
    const mx = (w + (i / req.nx) * (e - w) + 180) / 360;
    return Math.min(m.width - 1, Math.max(0, Math.floor(((mx - m.merc[0]) / (m.merc[2] - m.merc[0])) * m.width)));
  };
  const line = (j: number) => {
    const lat = s + (j / req.ny) * (n - s);
    const my = (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
    return Math.min(m.height - 1, Math.max(0, Math.floor(((my - m.merc[1]) / (m.merc[3] - m.merc[1])) * m.height))) * m.width;
  };
  const columns = Array.from({ length: req.nx }, (_, i) => steps.map((d) => column(i + 0.5 + d / kx)));
  const lines = Array.from({ length: req.ny }, (_, j) => steps.map((d) => line(j + 0.5 + d / ky)));
  const out = new Float32Array(req.nx * req.ny);
  for (let j = 0; j < req.ny; j++) for (let i = 0; i < req.nx; i++) {
    let sum = 0;
    for (const y of lines[j]!) for (const x of columns[i]!) sum += Math.max(0, m.data[y + x]!);
    out[j * req.nx + i] = sum / (steps.length * steps.length);
  }
  return out;
}

/** Each cell's width and height in km. */
export function cellKm(req: GridRequest): [number, number] {
  const [w, s, e, n] = req.bbox;
  const mid = ((s + n) / 2) * (Math.PI / 180);
  return [((e - w) / req.nx) * 111.32 * Math.cos(mid), ((n - s) / req.ny) * 111.32];
}
