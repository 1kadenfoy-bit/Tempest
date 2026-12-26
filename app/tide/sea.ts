// The forecasts of the sea, as the Tides layer asks for them: the runs, the
// grids over the map one hour at a time, the weather's part at a station, and
// the current at a place. Online only, a few requests at a time.
import { CURRENT_BOX, EASTWARD, fetchSeaGrid, fetchSeaPoint, fetchSeaRun, LEVEL, NORTHWARD, SURGE, type SeaGrid, type SeaRun } from '../../adapters/eccc-geomet/sea';
import type { GridRequest } from '../../core/geo/grid-request';
import { spread } from '../../core/tide/map';
import { evenly, type Series } from '../../core/tide/series';
import { fewAtATime, Kept } from './kept';

const H = 3_600_000, RUN_FRESH = 20 * 60_000, AT_ONCE = 5;
const runs = new Kept<SeaRun>(RUN_FRESH, 4);
const grids = new Kept<SeaGrid>(6 * H, 160);
const points = new Kept<Series>(12 * H, 12);

export const levelRun = (): Promise<SeaRun | null> => runs.ask(LEVEL, () => fetchSeaRun(LEVEL));
export const heldLevelRun = (): SeaRun | null => runs.held(LEVEL);
export const currentRun = (): Promise<SeaRun | null> => runs.ask(EASTWARD, () => fetchSeaRun(EASTWARD));
export const heldCurrentRun = (): SeaRun | null => runs.held(EASTWARD);
/** Why the last ask for a run or a grid failed, or null. */
export const seaFailure = (): string | null => runs.failure ?? grids.failure;

export const covers = (r: SeaRun | null, t: Date): r is SeaRun => !!r && t.getTime() >= r.from.getTime() && t.getTime() <= r.to.getTime();

/** The forecast's squares are about 0.14° wide; asked for no finer. */
const SQUARE = 0.125;
/** Coasts are filled this far inland (degrees), for the inlets the squares miss. */
const FILL = 1.3;

const levelKey = (r: SeaRun, layer: string, req: GridRequest, t: Date) => `${layer}|${r.run.getTime()}|${req.bbox.join(',')}|${req.spacing}|${t.getTime()}`;

function levelPart(r: SeaRun, layer: string, req: GridRequest, t: Date): Promise<SeaGrid | null> {
  const [w, s, e, n] = req.bbox, step = Math.max(SQUARE, req.spacing);
  return grids.ask(levelKey(r, layer, req, t), async () => {
    const got = await fetchSeaGrid(layer, req.bbox, Math.min(720, Math.max(2, Math.round((e - w) / step))), Math.min(360, Math.max(2, Math.round((n - s) / step))), t);
    return { ...got, ...spread(got, Math.ceil(FILL / step)), bbox: got.bbox };
  });
}
export interface SeaHour { sea: SeaGrid; surge: SeaGrid | null }
/** The sea over a box at one hour; `alone` leaves out the weather's own part (far out, where no station corrects it). */
export async function seaAt(r: SeaRun, req: GridRequest, t: Date, alone: boolean): Promise<SeaHour | null> {
  const [sea, surge] = await Promise.all([levelPart(r, LEVEL, req, t), alone ? null : levelPart(r, SURGE, req, t)]);
  return sea ? { sea, surge } : null;
}
/** The same, only when it is in memory already. */
export function heldSea(r: SeaRun, req: GridRequest, t: Date, alone: boolean): SeaHour | null {
  const sea = grids.held(levelKey(r, LEVEL, req, t)), surge = alone ? null : grids.held(levelKey(r, SURGE, req, t));
  return sea && (alone || surge) ? { sea, surge } : null;
}
/** The whole sea in 2° squares, about 60 kB a part: stands in while a new view's own grid is on its way. */
const WORLD: GridRequest = { bbox: [-180, -80, 180, 84], nx: 180, ny: 82, key: 'the whole sea', shift: 0, spacing: 2 };
export const worldAt = (r: SeaRun, t: Date): Promise<SeaHour | null> => seaAt(r, WORLD, t, false);
export const heldWorld = (r: SeaRun, t: Date): SeaHour | null => heldSea(r, WORLD, t, false);

/**
 * The weather's part at a place on the coast (m), through the run: from the
 * sea square nearest to it, every 3 hours for 4 days, then every 6 (it changes
 * slowly). The first value stands for the hours before the run. The day round
 * now comes first, and is handed to `soon` while the rest is on its way.
 */
export function surgeAt(r: SeaRun, lat: number, lon: number, soon?: (s: Series) => void): Promise<Series | null> {
  return points.ask(`weather at a station|${r.run.getTime()}|${lat.toFixed(3)},${lon.toFixed(3)}`, async () => {
    const reach = 0.6, wide = reach / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const around = await fetchSeaGrid(SURGE, [lon - wide, lat - reach, lon + wide, lat + reach], 10, 10, r.from);
    let best = Infinity, place = { lat, lon };
    for (let j = 0; j < around.ny; j++) for (let i = 0; i < around.nx; i++) {
      if (!Number.isFinite(around.values[j * around.nx + i]!)) continue;
      const x = around.bbox[0] + ((i + 0.5) / around.nx) * (around.bbox[2] - around.bbox[0]), y = around.bbox[1] + ((j + 0.5) / around.ny) * (around.bbox[3] - around.bbox[1]);
      const d = Math.hypot(y - lat, (x - lon) * Math.cos((lat * Math.PI) / 180));
      if (d < best) { best = d; place = { lat: y, lon: x }; }
    }
    if (best === Infinity) throw new Error('no sea in the forecast near this station');
    const hours: Date[] = [];
    for (let t = r.from.getTime(); t <= r.to.getTime(); t += (t < r.from.getTime() + 96 * H ? 3 : 6) * H) hours.push(new Date(t));
    // One hour that does not come leaves a gap to blend over; the source not answering at all is a failure.
    let failed: unknown = null;
    const got: { t: number; v: number }[] = [], now = Date.now(), near = (t: Date) => t.getTime() > now - 4 * H && t.getTime() < now + 24 * H;
    const read = (list: Date[]) => fewAtATime(list, AT_ONCE, async (t) => { const v = await fetchSeaPoint(SURGE, place.lat, place.lon, t).catch((err) => { failed = err; return NaN; }); if (Number.isFinite(v)) got.push({ t: t.getTime(), v }); });
    const series = (before: number): Series => {
      got.sort((a, b) => a.t - b.t);
      const from = got[0]!.t - before;
      return evenly([{ t: from, v: got[0]!.v }, ...got], from, H, Math.round((got.at(-1)!.t - from) / H) + 1, 49 * H);
    };
    await read(hours.filter(near));
    if (got.length > 1) soon?.(series(0));
    await read(hours.filter((t) => !near(t)));
    if (got.length < hours.length / 2) throw failed ?? new Error('no weather part at this station');
    return series(48 * H);
  });
}

type Box = readonly [number, number, number, number];
export interface Currents { bbox: [number, number, number, number]; nx: number; ny: number; east: Float32Array; north: Float32Array }
/** The part of a box the currents cover, on a steady lattice so small moves reuse it; null outside. */
export function currentBox([w, s, e, n]: Box): [number, number, number, number] | null {
  const snap = e - w > 2 ? 1 : 0.5, out: [number, number, number, number] = [
    Math.max(CURRENT_BOX[0], Math.floor(w / snap) * snap), Math.max(CURRENT_BOX[1], Math.floor(s / snap) * snap),
    Math.min(CURRENT_BOX[2], Math.ceil(e / snap) * snap), Math.min(CURRENT_BOX[3], Math.ceil(n / snap) * snap)];
  return out[0] < out[2] - 0.05 && out[1] < out[3] - 0.05 ? out : null;
}
/** Squares of currents across a box, at most: the forecast's own are 500 m. */
const MOST_SQUARES = 260;
/** The same for the whole area's currents, which stand in while a view's own are on their way. */
const WHOLE_SQUARES = 130;
const WHOLE: [number, number, number, number] = [CURRENT_BOX[0], CURRENT_BOX[1], CURRENT_BOX[2], CURRENT_BOX[3]];
const currentKey = (r: SeaRun, layer: string, b: Box, t: Date, most = MOST_SQUARES) => `${layer}|${r.run.getTime()}|${b.join(',')}|${most}|${t.getTime()}`;
const joined = (u: SeaGrid | null, v: SeaGrid | null): Currents | null => (u && v && u.nx === v.nx && u.ny === v.ny ? { bbox: u.bbox, nx: u.nx, ny: u.ny, east: u.values, north: v.values } : null);

export async function currentsAt(r: SeaRun, b: [number, number, number, number], t: Date, most = MOST_SQUARES): Promise<Currents | null> {
  const nx = Math.min(most, Math.round((b[2] - b[0]) / 0.0069)), ny = Math.min(most, Math.round((b[3] - b[1]) / 0.0045));
  const [u, v] = await Promise.all([EASTWARD, NORTHWARD].map((l) => grids.ask(currentKey(r, l, b, t, most), async () => {
    const got = await fetchSeaGrid(l, b, nx, ny, t);
    // A square or two into the shore: the forecast's coast is cut in 500 m steps, the map's is not.
    return { ...got, ...spread(got, 2), bbox: got.bbox };
  })));
  return joined(u!, v!);
}
export const heldCurrents = (r: SeaRun, b: Box, t: Date, most = MOST_SQUARES): Currents | null => joined(grids.held(currentKey(r, EASTWARD, b, t, most)), grids.held(currentKey(r, NORTHWARD, b, t, most)));
export const wholeCurrentsAt = (r: SeaRun, t: Date): Promise<Currents | null> => currentsAt(r, WHOLE, t, WHOLE_SQUARES);
export const heldWholeCurrents = (r: SeaRun, t: Date): Currents | null => heldCurrents(r, WHOLE, t, WHOLE_SQUARES);

export interface Flow { east: Series; north: Series }
/**
 * The current at a place, hour by hour through the run (m/s, towards the east
 * and north); empty series where the forecast has none. The hours round now
 * come first, and are handed to `soon` while the rest is on its way.
 */
export async function flowAt(r: SeaRun, lat: number, lon: number, soon?: (f: Flow) => void): Promise<Flow | null> {
  const count = Math.round((r.to.getTime() - r.from.getTime()) / H) + 1, hours = Array.from({ length: count }, (_, k) => new Date(r.from.getTime() + k * H));
  const key = `current at the pin|${r.run.getTime()}|${lat.toFixed(4)},${lon.toFixed(4)}`;
  const now = Date.now(), near = (t: Date) => t.getTime() > now - 4 * H && t.getTime() < now + 13 * H;
  const first: Partial<Flow> = {};
  const series = (part: 'east' | 'north', layer: string) => points.ask(`${key}|${layer}`, async () => {
    const values = new Array<number>(count).fill(NaN), of = (v: number[]): Series => ({ from: r.from.getTime(), step: H, values: v });
    if (!Number.isFinite(await fetchSeaPoint(layer, lat, lon, hours[0]!))) return of([]);
    const read = (list: Date[]) => fewAtATime(list, AT_ONCE, async (t) => { values[Math.round((t.getTime() - r.from.getTime()) / H)] = await fetchSeaPoint(layer, lat, lon, t).catch(() => NaN); });
    await read(hours.filter(near));
    first[part] = of([...values]);
    if (first.east && first.north) soon?.({ east: first.east, north: first.north });
    await read(hours.filter((t) => !near(t)));
    return of(values);
  });
  const [east, north] = await Promise.all([series('east', EASTWARD), series('north', NORTHWARD)]);
  return east && north ? { east, north } : null;
}
