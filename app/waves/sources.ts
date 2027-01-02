// The wave forecasts as the Waves layer asks for them: the runs, the grids
// over the map one step at a time, and the wind over lakes and inlets. Online
// only; what came is kept in memory while the app is open.
import { COASTS, fetchWaveGrid, fetchWaveRun, type SeaRun } from '../../adapters/eccc-geomet/waves';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { fetchSurfaceField } from '../../adapters/openmeteo-maps/surface-field';
import { fetchWaveField, fetchWaveFiles } from '../../adapters/openmeteo-maps/waves';
import { gridRequest, WORLD_LIMIT, wrapLon, type BBox } from '../../core/geo/grid-request';
import { carryIn, kmOf, type Filled } from '../../core/waves/field';
import type { Wind } from '../../core/waves/growth';
import { Kept } from '../tide/kept';

export const H = 3_600_000, STEP = 3 * H;
const RUN_FRESH = 20 * 60_000;
export type Part = 'all' | 'swell';

const eccc = new Kept<SeaRun>(RUN_FRESH, 4), files = new Kept<RunMetadata>(RUN_FRESH, 2), grids = new Kept<Filled>(6 * H, 150), winds = new Kept<WindGrid>(6 * H, 80);
export const coastalRun = (): Promise<SeaRun | null> => eccc.ask('coastal waves', () => fetchWaveRun('coastal'));
export const globalRun = (): Promise<SeaRun | null> => eccc.ask('global waves', () => fetchWaveRun('global'));
export const filesRun = (): Promise<RunMetadata | null> => files.ask('wave files', () => fetchWaveFiles());
export const heldCoastal = (): SeaRun | null => eccc.held('coastal waves');
export const heldGlobal = (): SeaRun | null => eccc.held('global waves');
export const heldFiles = (): RunMetadata | null => files.held('wave files');
/** Why the last ask failed, or null. */
export const waveFailure = (): string | null => files.failure ?? eccc.failure ?? grids.failure;

export const covers = (r: SeaRun | null, t: number): r is SeaRun => !!r && t >= r.from.getTime() && t <= r.to.getTime();
export const hasStep = (r: RunMetadata | null, t: number): r is RunMetadata => !!r && r.validTimes.some((v) => v.getTime() === t);

/** What each source holds of the sea (degrees), and how far its waves are carried in over the coast (km). */
const SQUARE = { coastal: 0.0225, files: 0.083, global: 0.25 }, CARRY = { coastal: 12, files: 24, global: 60 };
/** Squares along a side of one grid, at most. */
const MOST = 240;
/** The box RDWPS has numbers in, islands of it (core/waves/field.ts, `alone`). */
const COASTAL_BOX: BBox = [-152.6, 27.3, -40.8, 70.6];
export const WHOLE: BBox = [-180, -80, 180, 84];

/** A box past the 180° line as the pieces the sources can be asked for. */
function pieces([w, s, e, n]: BBox): BBox[] {
  if (e - w >= 360) return [[-180, s, 180, n]];
  const a = wrapLon(w), b = a + (e - w);
  return b <= 180 ? [[a, s, b, n]] : [[a, s, 180, n], [-180, s, b - 360, n]];
}
const overlap = (a: BBox, b: BBox): BBox | null => { const o: BBox = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return o[2] - o[0] > 0 && o[3] - o[1] > 0 ? o : null; };

export type Source = 'coastal' | 'files' | 'global';
/** One grid to ask for. */
export interface Ask { source: Source; part: Part; bbox: BBox; nx: number; ny: number; t: number }
/** A grid is never asked for over less than this (degrees): close in, every zoom and most of a drag then share one grid, in the model's own squares (about 90 KB). On steps of half a degree. */
const LEAST_ASK = 2, STEPS = 2;
function roomy([w, s, e, n]: BBox): BBox {
  const grow = (a: number, b: number): [number, number] => (b - a >= LEAST_ASK ? [a, b] : [Math.floor(((a + b - LEAST_ASK) / 2) * STEPS) / STEPS, Math.ceil(((a + b + LEAST_ASK) / 2) * STEPS) / STEPS]);
  const [x0, x1] = grow(w, e), [y0, y1] = grow(s, n);
  return [x0, y0, x1, y1];
}
/** The grids of a source over a box at one step; none where it does not reach. */
export function asks(source: Source, part: Part, view: BBox, t: number): Ask[] {
  const box = roomy(view);
  return pieces([box[0], Math.max(-80, box[1]), box[2], Math.min(84, box[3])]).flatMap((p) => {
    const b = source === 'coastal' ? overlap(p, COASTAL_BOX) : p;
    if (!b) return [];
    const [w, s, e, n] = b, narrow = Math.max(0.2, Math.cos((((s + n) / 2) * Math.PI) / 180)), q = SQUARE[source];
    return [{ source, part, bbox: b, t, nx: Math.min(MOST, Math.max(2, Math.round(((e - w) * narrow) / q))), ny: Math.min(MOST, Math.max(2, Math.round((n - s) / q))) }];
  });
}
const runKey = (s: Source): number => (s === 'files' ? heldFiles()?.referenceTime : s === 'coastal' ? heldCoastal()?.run : heldGlobal()?.run)?.getTime() ?? 0;
/** The same source, run, part and step, whatever the box. */
const kin = (a: Ask) => `waves ${a.source}|${runKey(a.source)}|${a.part}|${a.t}|`;
const key = (a: Ask) => `${kin(a)}${a.bbox.join(',')}|${a.nx}x${a.ny}`;
export const heldGrid = (a: Ask): Filled | null => grids.held(key(a));
/**
 * Grids already held of the same forecast that reach into a box, finest first:
 * they stand in while the box's own is on its way. Without them the whole
 * earth's wide squares stood in, and the sea changed colour and direction in
 * the middle of a pinch (Kaden, Jan 1 2027: "buggy when zooming in and out").
 */
export function heldNear(a: Ask): Filled[] {
  const same = kin(a), out: Filled[] = [];
  for (const [k, g] of grids.all()) if (k.startsWith(same) && g.bbox[2] - g.bbox[0] < 359 && overlap(a.bbox, [...g.bbox])) out.push(g);
  return out.sort((x, y) => x.km - y.km).slice(0, 4);
}
export function grid(a: Ask): Promise<Filled | null> {
  return grids.ask(key(a), async () => {
    const time = new Date(a.t), got = a.source === 'files' ? await fetchWaveField(heldFiles()!, time, a.part, a) : await fetchWaveGrid(a.source, a.part, a.bbox, a.nx, a.ny, time);
    return { ...carryIn(got, Math.max(1, Math.ceil(CARRY[a.source] / kmOf(got)))), ...(a.source === 'coastal' ? { alone: COASTS } : {}) };
  });
}
/** The same box in wider squares, for a stand-in: at most this many a side. */
export const coarse = (a: Ask): Ask => ({ ...a, nx: Math.min(a.nx, 80), ny: Math.min(a.ny, 80) });
/** The whole earth's waves in 1° squares: the map zoomed right out, and what stands in while a view's own are on their way. */
export const wholeAsk = (part: Part, t: number): Ask => ({ source: 'global', part, bbox: WHOLE, nx: 360, ny: 164, t });

// ---- the wind over lakes and inlets

export interface WindGrid { bbox: BBox; nx: number; ny: number; u: Float32Array; v: Float32Array; run: RunMetadata }
/** The run and step that hold an hour: the first model of the chain that reaches it; before the first run, its first step. */
export function windStep(runs: readonly RunMetadata[], t: number): { run: RunMetadata; time: Date } | null {
  for (const run of runs) {
    let best: Date | null = null;
    for (const v of run.validTimes) if (Math.abs(v.getTime() - t) <= 1.6 * H && (!best || Math.abs(v.getTime() - t) < Math.abs(best.getTime() - t))) best = v;
    if (best) return { run, time: best };
  }
  const run = runs[0], first = run?.validTimes[0];
  return run && first && t < first.getTime() && t > first.getTime() - 24 * H ? { run, time: first } : null;
}
function windAsk(runs: readonly RunMetadata[], box: BBox, zoom: number, t: number) {
  const at = windStep(runs, t), req = at && gridRequest(box, Math.min(8, zoom + 1), WORLD_LIMIT, 0.5);
  return at && req ? { ...at, req, key: `wind over water|${at.run.model}|${at.run.referenceTime.getTime()}|${req.key}|${at.time.getTime()}` } : null;
}
export function windGrid(runs: readonly RunMetadata[], box: BBox, zoom: number, t: number): Promise<WindGrid | null> {
  const a = windAsk(runs, box, zoom, t);
  return a ? winds.ask(a.key, async () => {
    const f = await fetchSurfaceField(a.run, a.time, ['wind_speed_10m', 'wind_direction_10m'], a.req), s = f.values.wind_speed_10m!, d = f.values.wind_direction_10m!;
    return { bbox: f.bbox, nx: f.nx, ny: f.ny, run: a.run, u: s.map((x, i) => -x * Math.sin((d[i]! * Math.PI) / 180)), v: s.map((x, i) => -x * Math.cos((d[i]! * Math.PI) / 180)) };
  }) : Promise.resolve(null);
}
export function heldWind(runs: readonly RunMetadata[], box: BBox, zoom: number, t: number): WindGrid | null {
  const a = windAsk(runs, box, zoom, t);
  return a && winds.held(a.key);
}
export function windOf(g: WindGrid | null, lon: number, lat: number): Wind | null {
  if (!g) return null;
  const i = Math.floor(((lon - g.bbox[0]) / (g.bbox[2] - g.bbox[0])) * g.nx), j = Math.floor(((lat - g.bbox[1]) / (g.bbox[3] - g.bbox[1])) * g.ny);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return null;
  const u = g.u[j * g.nx + i]!, v = g.v[j * g.nx + i]!;
  return Number.isFinite(u) && Number.isFinite(v) ? { u, v } : null;
}
