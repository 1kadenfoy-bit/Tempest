// A model's hours at a place or over a box from Open-Meteo's files by variable
// (`data/<model>/<variable>/chunk_<n>.om`, [y, x, time]), which the point
// service itself answers from. The files by hour (run-metadata.ts) hold the
// same numbers, one file an hour: a pin read from them took some 2,300
// downloads, and Kaden's phone lost 8% of its battery in 22 minutes (Jan 2, 2027).
//
// Checked Jan 2, 2027 from the build machine, live, for the models in HOURLY:
// - every value the same as in the files by hour, over the whole run; where
//   those hold the amount of a step of three hours (GDPS after 84 h), these
//   hold a third of it at each of its hours, as the point service does;
// - a file holds `chunk_time_length` steps of `temporal_resolution_seconds`;
//   n = steps since 1970 / that length, rounded down;
// - the newest files are written again with each run, one variable after
//   another (over half an hour for HRDPS), and `static/meta.json`, which names
//   the run, after the last of them. So the files are one run's when meta.json
//   names it and none of them was written later than it.
import { isAmount, type VariableName } from '../../core/vocabulary';
import { placeCell, readHoursBox, readPointFast, type HoursPart } from '../../render/openmeteo-starter/om-reader';
import { source, stepFileUrl, type RunMetadata } from './run-metadata';

/** Models whose files by variable were compared with their files by hour. */
const HOURLY = new Set(['cmc_gem_hrdps', 'cmc_gem_rdps_10km', 'cmc_gem_gdps_15km', 'cmc_gem_gdps_15km_upper_level', 'ncep_hrrr_conus', 'ncep_gfs013', 'ncep_gfs025', 'ecmwf_ifs', 'ecmwf_ifs025']);
const BASE = source.baseUrl.replace('data_spatial', 'data');

export interface HoursMeta { run: number; stepMs: number; length: number; written: number }

export function parseHoursMeta(json: unknown, lastModified: string | null): HoursMeta | null {
  const o = (json ?? {}) as Record<string, unknown>, run = o.last_run_initialisation_time, step = o.temporal_resolution_seconds, length = o.chunk_time_length, written = Date.parse(lastModified ?? '');
  return typeof run === 'number' && typeof step === 'number' && typeof length === 'number' && step > 0 && length > 0 && Number.isFinite(written)
    ? { run: run * 1000, stepMs: step * 1000, length, written } : null;
}

/** The stretches of a variable's files that hold the steps from `first` to `last` (steps since 1970). */
export function partsFor(model: string, variable: string, run: Date, length: number, first: number, last: number): HoursPart[] {
  const out: HoursPart[] = [];
  for (let n = Math.floor(first / length); n <= Math.floor(last / length); n++) {
    const start = Math.max(first, n * length), end = Math.min(last + 1, (n + 1) * length);
    // The run in the address: the file is written again with the next one.
    out.push({ url: `${BASE}/${model}/${variable}/chunk_${n}.om?run=${run.toISOString().slice(0, 13)}`, from: start - n * length, to: end - n * length, at: start - first });
  }
  return out;
}

/** Fallen from one step to the next: the hours after `from` up to `to`, cell by cell. */
export function sumHours(steps: readonly Float32Array[], from: number, to: number): Float32Array {
  const out = new Float32Array(steps[to]!.length);
  for (let k = from + 1; k <= to; k++) for (let c = 0; c < out.length; c++) out[c]! += steps[k]![c]!;
  return out;
}

/**
 * Each variable's model cells over `ranges` at each of `times` (in order), an
 * amount being what fell since the time before, or null when
 * these files cannot give this run (another model, the next run being written,
 * a file missing): the files by hour can.
 */
export async function readHours(run: RunMetadata, times: readonly Date[], variables: readonly string[], ranges: { start: number; end: number }[]): Promise<Record<string, Float32Array[]> | null> {
  if (!HOURLY.has(run.model) || !times.length || !variables.length) return null;
  try {
    const res = await fetch(`${BASE}/${run.model}/static/meta.json`, { cache: 'no-store' });
    const meta = res.ok ? parseHoursMeta(await res.json(), res.headers.get('last-modified')) : null;
    if (!meta || meta.run !== run.referenceTime.getTime()) return null;
    const at = times.map((t) => t.getTime() / meta.stepMs), before = run.validTimes.filter((t) => t < times[0]!).at(-1);
    // An amount at the first time is counted from the step before it; the run's own first hour has none (what the files hold there is the run before's).
    const from = before && variables.some((v) => isAmount(v as VariableName)) ? before.getTime() / meta.stepMs : at[0]!, last = at.at(-1)!;
    if (![from, ...at].every(Number.isInteger)) return null;
    let oneRun = true;
    const got = await readHoursBox(run.model, (v) => partsFor(run.model, v, run.referenceTime, meta.length, from, last), last - from + 1, variables, ranges, (written) => { if (!(written <= meta.written)) oneRun = false; });
    if (!oneRun) return null;
    return Object.fromEntries(variables.map((v) => [v, at.map((x, i) => {
      const steps = got[v]!, own = steps[x - from]!;
      if (!isAmount(v as VariableName)) return own;
      return i || before ? sumHours(steps, (i ? at[i - 1]! : from) - from, x - from) : new Float32Array(own.length).fill(NaN);
    })]));
  } catch (err) {
    console.warn(`${run.model}: reading the files by hour instead`, err);
    return null;
  }
}

/** The values at one place at each of `times`, as readHours gives them; null as there. */
export async function readHoursAt(run: RunMetadata, times: readonly Date[], variables: readonly string[], lat: number, lon: number): Promise<Record<string, number[]> | null> {
  if (!HOURLY.has(run.model)) return null;
  const cell = placeCell(run.model, lat, lon), got = cell && await readHours(run, times, variables, cell);
  return got && Object.fromEntries(Object.entries(got).map(([v, steps]) => [v, steps.map((s) => s[0]!)]));
}

/** The values at one place: from the files by variable, or else from the files by hour. */
export const readPoint = async (run: RunMetadata, times: readonly Date[], variables: readonly string[], lat: number, lon: number): Promise<Record<string, number[]>> =>
  await readHoursAt(run, times, variables, lat, lon) ?? readPointFast(run.model, times.map((t) => stepFileUrl(run.model, run.referenceTime, t)), [...variables], lat, lon);
