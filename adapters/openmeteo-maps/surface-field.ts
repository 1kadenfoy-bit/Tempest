// The model's own surface values over a box, from one step's map file:
// 2 m temperature and humidity, 10 m wind and gust (Dec 4, globe task 8: the
// temperature and wind layers zoomed out on the globe, and the rain/snow
// split there). Each cell of the regular grid is the mean of the model's cells
// inside it on the coarse grids (core/geo/grid-request.ts, MEAN_FROM).
//
// Models store the 10 m wind two ways (read from each model's latest.json on
// Dec 4): as speed and direction (the Canadian models), or as its east and
// north parts (GFS, ICON, ECMWF IFS). Both become the vocabulary's speed,
// direction and gust here: the speed is the mean speed (so a cell of
// changeable winds does not read calm), the direction that of the mean wind.
import { MEAN_FROM, type GridRequest } from '../../core/geo/grid-request';
import type { GridField, VariableName } from '../../core/vocabulary';
import { coveringRanges } from '../../render/openmeteo-starter';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import type { NativeBox } from '../../render/openmeteo-starter';
import { cellAtPlace, readBoxFast, readWideBox } from '../../render/openmeteo-starter/om-reader';
import { MODELS } from './point-series';
import { source, stepFileUrl, type RunMetadata } from './run-metadata';

/** What a surface field can hold. */
export type SurfaceVariable = 'temperature_2m' | 'relative_humidity_2m' | 'wind_speed_10m' | 'wind_direction_10m' | 'wind_gusts_10m';

const WIND: SurfaceVariable[] = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];

/** The file's own variables to read for what is asked (those it lacks are left out). */
export function fileVariables(run: Pick<RunMetadata, 'variables'>, asked: readonly SurfaceVariable[]): string[] {
  const has = (v: string) => run.variables.includes(v);
  const out = new Set<string>();
  for (const v of asked) {
    if (!WIND.includes(v)) { if (has(v)) out.add(v); continue; }
    if (v === 'wind_gusts_10m') { if (has(v)) out.add(v); continue; }
    if (has('wind_speed_10m') && has('wind_direction_10m')) { out.add('wind_speed_10m'); out.add('wind_direction_10m'); }
    else if (has('wind_u_component_10m') && has('wind_v_component_10m')) { out.add('wind_u_component_10m'); out.add('wind_v_component_10m'); }
  }
  return [...out];
}

/**
 * Per model cell: the wind's east and north parts and its speed (km/h), from
 * speed and direction (km/h, degrees it blows from) or from the parts (the
 * files keep those in m/s). Null when the file has neither.
 */
export function windParts(values: Record<string, Float32Array>): { u: Float32Array; v: Float32Array; speed: Float32Array } | null {
  const sp = values.wind_speed_10m, dir = values.wind_direction_10m;
  if (sp && dir && sp.length) {
    const u = new Float32Array(sp.length), v = new Float32Array(sp.length);
    for (let i = 0; i < sp.length; i++) {
      const r = (dir[i]! * Math.PI) / 180;
      u[i] = -sp[i]! * Math.sin(r);
      v[i] = -sp[i]! * Math.cos(r);
    }
    return { u, v, speed: sp };
  }
  const ue = values.wind_u_component_10m, ve = values.wind_v_component_10m;
  if (ue && ve && ue.length) {
    const u = new Float32Array(ue.length), v = new Float32Array(ue.length), speed = new Float32Array(ue.length);
    for (let i = 0; i < ue.length; i++) {
      u[i] = ue[i]! * 3.6;
      v[i] = ve[i]! * 3.6;
      speed[i] = Math.hypot(u[i]!, v[i]!);
    }
    return { u, v, speed };
  }
  return null;
}

/** The direction a wind of east and north parts blows from, in degrees clockwise from north. */
export const fromDirection = (u: number, v: number): number => ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;

/**
 * The model's surface values asked for, over the request's grid. Values the
 * model's file lacks are missing from the field (never zero): ECMWF IFS keeps
 * dew point, not humidity, so its snow share falls back to its own split.
 */
export async function fetchSurfaceField(run: RunMetadata, validTime: Date, asked: readonly SurfaceVariable[], req: GridRequest): Promise<GridField> {
  const vars = fileVariables(run, asked);
  const ranges = coveringRanges(run.model, req.bbox);
  const mean = req.spacing >= MEAN_FROM;
  const url = stepFileUrl(run.model, run.referenceTime, validTime);
  // Every variable fitted at once, in a worker (Performance fix 14): where each model cell falls is worked out once.
  const fit = (box: NativeBox) => {
    const plain = (['temperature_2m', 'relative_humidity_2m'] as const).filter((v) => asked.includes(v) && box.values[v]?.length);
    const parts = asked.some((v) => WIND.includes(v)) ? windParts(box.values) : null;
    const cells: Record<string, Float32Array> = Object.fromEntries(plain.map((v) => [v, box.values[v]!]));
    if (parts) Object.assign(cells, { u: parts.u, v: parts.v, s: parts.speed }, box.values.wind_gusts_10m?.length ? { wind_gusts_10m: box.values.wind_gusts_10m } : {});
    // Off the model's area: no value (NaN), never 0 °C or calm. The box was read for this alone: its arrays are handed over.
    return regridAsync({ ...box, values: cells }, Object.keys(cells), req.bbox, req.nx, req.ny, mean, NaN, true);
  };
  // The coarse grids are wide boxes: read in large blocks (fewer requests), one file unpacked at a time.
  const out = mean ? await readWideBox(run.model, url, vars, ranges, fit) : await fit(await readBoxFast(run.model, url, vars, ranges));
  const values: Partial<Record<VariableName, Float32Array>> = {};
  for (const v of ['temperature_2m', 'relative_humidity_2m'] as const) if (out[v]) values[v] = out[v];
  if (out.u) {
    const u = out.u, v = out.v!, speed = out.s!;
    values.wind_speed_10m = speed;
    values.wind_direction_10m = Float32Array.from(u, (x, i) => fromDirection(x, v[i]!));
    values.wind_gusts_10m = out.wind_gusts_10m ?? speed;
  }
  return {
    label: {
      source: source.id, model: run.model, run: run.referenceTime, gridKm: MODELS[run.model]?.gridKm ?? NaN,
      licence: source.licence, attribution: source.attribution, fetchedAt: new Date(), offline: source.offline,
    },
    validTime,
    stepHours: 1,
    bbox: req.bbox,
    nx: req.nx,
    ny: req.ny,
    values: values as GridField['values'],
  };
}

/** The 10 m wind at places close together (one lake), at one hour: km/h towards the east and north, not a number outside the model. */
export async function fetchPlacesWind(run: RunMetadata, time: Date, places: readonly { lat: number; lon: number }[]): Promise<{ u: number; v: number }[]> {
  const lats = places.map((p) => p.lat), lons = places.map((p) => p.lon), ranges = coveringRanges(run.model, [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)]);
  if (ranges.some((r) => r.end <= r.start)) return places.map(() => ({ u: NaN, v: NaN }));
  const box = await readBoxFast(run.model, stepFileUrl(run.model, run.referenceTime, time), fileVariables(run, ['wind_speed_10m', 'wind_direction_10m']), ranges);
  return places.map((p) => {
    const w = windParts(Object.fromEntries(Object.keys(box.values).map((k) => [k, Float32Array.of(cellAtPlace(box, k, p.lat, p.lon))])));
    return w ? { u: w.u[0]!, v: w.v[0]! } : { u: NaN, v: NaN };
  });
}
