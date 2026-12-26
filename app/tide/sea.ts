// The forecasts of the sea, as the Tides layer asks for them: the runs, the
// grids over the map one hour at a time, and the weather's part at a station. Online only, a few requests at a time.
import { fetchSeaGrid, fetchSeaPoint, fetchSeaRun, LEVEL, SURGE, type SeaGrid, type SeaRun } from '../../adapters/eccc-geomet/sea';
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
