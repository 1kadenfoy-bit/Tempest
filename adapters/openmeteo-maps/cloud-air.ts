// The air the clouds are worked out from (Dec 22, 2026): humidity on 19
// pressure levels from the ground to about 12 km, with temperature and height
// on fewer of them (both change smoothly between levels, so the rest are
// filled in along the logarithm of pressure). Checked Dec 22, 2026 in each
// model's latest.json: HRDPS, RDPS and GDPS (its upper-level files) carry all
// of them, HRRR, RRFS and GFS too.
import type { AirLevel } from '../../core/clouds/clouds';
import { boxOverGround, type AirBox } from '../../core/clouds/volume';
import { CLOUD_LEVELS, type CloudLevel, type CloudVariable, type VariableName } from '../../core/vocabulary';
import { cellAtPlace, coveringRanges, GROUND, readBoxFast, readGround, readPointFast, readWideBox } from '../../render/openmeteo-starter/om-reader';
import type { NativeBox } from '../../render/openmeteo-starter';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import { fetchApiSeries } from '../openmeteo-api/point-series';
import { groundFileUrl, stepFileUrl, type RunMetadata } from './run-metadata';

const TEMPERATURE_AT: readonly CloudLevel[] = [1000, 925, 850, 700, 600, 500, 400, 300, 200];
const HEIGHT_AT: readonly CloudLevel[] = [1000, 850, 700, 500, 300, 200];

const rh = (l: CloudLevel): CloudVariable => `relative_humidity_${l}hPa`;
const temp = (l: CloudLevel): CloudVariable => `temperature_${l}hPa`;
const height = (l: CloudLevel): CloudVariable => `geopotential_height_${l}hPa`;

export const CLOUD_VARIABLES: readonly CloudVariable[] = [...CLOUD_LEVELS.map(rh), ...TEMPERATURE_AT.map(temp), ...HEIGHT_AT.map(height)];

/** The humidity at 2 m, for the air next to the ground; GDPS and GFS keep it in another file, and do without. */
const NEAR_GROUND = 'relative_humidity_2m' satisfies VariableName;
const nearGround = (run: RunMetadata): (typeof NEAR_GROUND)[] => (run.variables.includes(NEAR_GROUND) ? [NEAR_GROUND] : []);

/**
 * Read far out, where every cell of a model is read for a whole continent or
 * more: 8 of the 34, about a quarter of the bytes (a globe's step is 57 MB with
 * all of them). The levels' heights are then the standard atmosphere's, within
 * about 300 m, which cannot be seen from there.
 */
const FAR_VARIABLES: readonly CloudVariable[] = [rh(925), rh(850), rh(700), rh(500), rh(400), rh(300), temp(850), temp(400)];
/** The standard atmosphere's height of a pressure (hPa), m. */
const standardHeight = (l: number) => 44_330.8 * (1 - (l / 1013.25) ** 0.190_263);

/** What a run's files list of them; empty when they cannot give clouds. */
export function cloudVariables(run: RunMetadata): CloudVariable[] {
  const has = new Set(run.variables);
  const got = CLOUD_VARIABLES.filter((v) => has.has(v));
  const count = (kind: string) => got.filter((v) => v.startsWith(kind)).length;
  return count('relative_humidity') >= 6 && count('temperature') >= 3 && count('geopotential_height') >= 3 ? got : [];
}

/** Where a level falls between those read: the two around it and the share of the upper one. */
function between(l: CloudLevel, known: readonly CloudLevel[]): [CloudLevel, CloudLevel, number] {
  let k = known.findIndex((x) => x <= l);
  if (k < 0) k = known.length - 1;
  if (known[k] === l || k === 0) k = Math.max(1, known[k] === l ? k : 1);
  const a = known[k - 1]!, b = known[k]!;
  return [a, b, Math.log(a / l) / Math.log(a / b)];
}

type Column = (v: CloudVariable) => ArrayLike<number | undefined> | undefined;

/** Every humidity level read, with its temperature and height for each of `n` places or times. */
function fill(got: Column, n: number): { z: Float32Array; t: Float32Array; rh: Float32Array }[] {
  const have = (levels: readonly CloudLevel[], name: (l: CloudLevel) => CloudVariable) => levels.filter((l) => (got(name(l))?.length ?? 0) >= n);
  const ts = have(TEMPERATURE_AT, temp), zs = have(HEIGHT_AT, height), hs = have(CLOUD_LEVELS, rh);
  if (ts.length < 2) return [];
  return hs.map((l) => {
    const mix = (known: readonly CloudLevel[], name: (x: CloudLevel) => CloudVariable) => {
      const [a, b, f] = between(l, known);
      const lo = got(name(a))!, hi = got(name(b))!;
      return Float32Array.from({ length: n }, (_, i) => (lo[i] ?? NaN) * (1 - f) + (hi[i] ?? NaN) * f);
    };
    const h = got(rh(l))!;
    return { z: zs.length < 2 ? new Float32Array(n).fill(standardHeight(l)) : mix(zs, height), t: mix(ts, temp), rh: Float32Array.from({ length: n }, (_, i) => h[i] ?? NaN) };
  });
}

/** Clouds are still worked out when the model's ground does not come, from the air alone. */
const noGround = (model: string) => (err: unknown): null => { console.warn(`clouds: no ground height of ${model}`, err); return null; };

/** The height of a model's own ground at a place (m; sea is 0); null when it does not come. */
export async function fetchModelGround(model: string, lat: number, lon: number): Promise<number | null> {
  const ranges = coveringRanges(model, [lon, lat, lon, lat], 0.03);
  const box = await readGround(model, groundFileUrl(model), ranges).catch(noGround(model));
  const z = box && cellAtPlace(box, GROUND, lat, lon);
  return Number.isFinite(z) ? z : null;
}

/**
 * The air clouds form in over a box at one step, over the model's own ground,
 * on a regular grid of nx × ny cells; `mean` (far out) averages the model's
 * cells into them.
 */
export async function fetchCloudAir(run: RunMetadata, step: Date, bbox: AirBox['bbox'], nx: number, ny: number, mean: boolean): Promise<AirBox> {
  const all = cloudVariables(run);
  if (!all.length) throw new Error(`${run.model}: no humidity by height`);
  const far = FAR_VARIABLES.filter((v) => all.includes(v));
  const vars = mean && far.length === FAR_VARIABLES.length ? far : [...all, ...nearGround(run)];
  const url = stepFileUrl(run.model, run.referenceTime, step), ranges = coveringRanges(run.model, bbox);
  const fit = (box: NativeBox) => regridAsync(box, vars.filter((v) => box.values[v]?.length), bbox, nx, ny, mean, NaN, true);
  const [values, ground] = await Promise.all([
    mean ? readWideBox(run.model, url, vars, ranges, fit) : readBoxFast(run.model, url, vars, ranges).then(fit),
    readGround(run.model, groundFileUrl(run.model), ranges, mean).then((box) => regridAsync(box, [GROUND], bbox, nx, ny, mean, NaN, true)).catch(noGround(run.model)),
  ]);
  const air: AirBox = { bbox, nx, ny, levels: fill((v) => values[v], nx * ny) };
  return ground ? boxOverGround(air, ground[GROUND]!, values[NEAR_GROUND]) : air;
}

/** The air over a point, step by step: by height, and the humidity at 2 m where the model's files have it. */
export interface PointAir { columns: AirLevel[][]; humidity: (number | undefined)[] }

const pointAir = (values: Partial<Record<string, number[]>>, n: number): PointAir => {
  const levels = fill((v) => values[v], n);
  return {
    columns: Array.from({ length: n }, (_, i) => levels.map((l) => ({ z: l.z[i]!, t: l.t[i]!, rh: l.rh[i]! }))),
    humidity: Array.from({ length: n }, (_, i) => values[NEAR_GROUND]?.[i]),
  };
};

/** The air over a point at every step, from the point service: one request. */
export async function fetchCloudPointApi(run: RunMetadata, times: Date[], lat: number, lon: number, fetchFn: typeof fetch): Promise<PointAir> {
  const [s] = await fetchApiSeries(run.model, run.referenceTime, [...CLOUD_VARIABLES, ...nearGround(run)], [{ lat, lon }], times, fetchFn, [times[0]!, times[times.length - 1]!]);
  const got = pointAir(s?.values ?? {}, times.length);
  if (!got.columns.some((c) => c.some((l) => Number.isFinite(l.rh)))) throw new Error('the point service gave no humidity by height');
  return got;
}

/** The same from the run's map files, a file per step. */
export async function fetchCloudPointFiles(run: RunMetadata, times: Date[], lat: number, lon: number): Promise<PointAir> {
  const vars = cloudVariables(run);
  if (!vars.length) throw new Error(`${run.model}: no humidity by height`);
  return pointAir(await readPointFast(run.model, times.map((t) => stepFileUrl(run.model, run.referenceTime, t)), [...vars, ...nearGround(run)], lat, lon), times.length);
}
