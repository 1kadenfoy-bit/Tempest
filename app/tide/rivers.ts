// The tidal Fraser and Pitt River, and Pitt Lake: ten days of readings at four
// gauges, carried ahead with the tide and the weather at the river's mouth
// (core/tide/river.ts). Read again every half hour while the layer looks at them.
import { fetchReadings, type Reading } from '../../adapters/eccc-hydrometric/gauges';
import { GAUGES, MOUTH } from '../../core/tide/places';
import { carryAhead, lakeLevel, LEARN_DAYS, STEP } from '../../core/tide/river';
import { at, evenly, type Series } from '../../core/tide/series';
import { stationNamed, stationTide, type TideStations } from '../../core/tide/stations';
import { Kept } from './kept';
import { levelRun, surgeAt } from './sea';

const H = 3_600_000, DAY = 24 * H, FRESH = 30 * 60_000;
const readings = new Kept<Reading[]>(FRESH, 8);
export const riverFailure = (): string | null => readings.failure;

/** What is left of the river's mouth's own readings once the tide is taken away, over its last hours: the weather, and the river's push. */
const LAST_HOURS = 12;

export interface Rivers { levels: Map<string, Series>; read: Date }

export async function loadRivers(all: TideStations): Promise<Rivers | null> {
  const mouth = stationNamed(all, MOUTH.name, MOUTH.lat, MOUTH.lon);
  if (!mouth) return null;
  const now = Date.now(), from = Math.floor((now - (LEARN_DAYS + 1.5) * DAY) / STEP) * STEP, count = Math.round(((LEARN_DAYS + 1.5 + 10) * DAY) / STEP);
  const [sea, ...gauges] = await Promise.all([MOUTH, ...GAUGES].map((g) => readings.ask(`gauge ${g.name}`, () => fetchReadings(g.id, new Date(from - H)))));
  if (!sea?.length) return null;
  const run = await levelRun(), surge = run ? await surgeAt(run, MOUTH.lat, MOUTH.lon) : null;
  const read = evenly(sea, from, STEP, count), end = sea.at(-1)!.t, level = new Float64Array(count);
  const weather = (t: number) => { const s = at(surge, t); return Number.isFinite(s) ? s : 0; };
  let off = 0, n = 0;
  for (let k = 0; k < count; k++) {
    const t = from + k * STEP;
    if (t > end || t < end - LAST_HOURS * H || !Number.isFinite(read.values[k]!)) continue;
    off += read.values[k]! - stationTide(all, mouth, t) - weather(t); n++;
  }
  off = n ? off / n : 0;
  for (let k = 0; k < count; k++) { const t = from + k * STEP, v = read.values[k]!; level[k] = Number.isFinite(v) ? v : stationTide(all, mouth, t) + weather(t) + off; }
  const levels = new Map<string, Series>();
  GAUGES.forEach((g, i) => {
    const got = gauges[i], ahead = got?.length ? carryAhead(evenly(got, from, STEP, count), { from, step: STEP, values: level }) : null;
    if (ahead) levels.set(g.name, ahead);
  });
  const pitt = levels.get('Pitt River');
  if (pitt) levels.set('Pitt Lake', lakeLevel(pitt));
  return levels.size ? { levels, read: new Date(end) } : null;
}
