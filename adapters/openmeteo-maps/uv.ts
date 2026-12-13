// The UV index from Open-Meteo's map files: NOAA's GFS at 13 km, the only
// model in the app's set that forecasts UV (checked Dec 12, 2026: the point
// service answers null for uv_index from GEM, HRDPS and ICON; GFS's
// latest.json in the map files lists uv_index and uv_index_clear_sky). The
// map and the pin read the same files, so they agree, and the point service's
// shared daily limit is not spent.
//
// Both values account for the sky differently: `uv_index` is with the
// forecast clouds, `uv_index_clear_sky` is what a clear sky would give. On a
// grey day they differ a lot (Dec 12 at North Vancouver: 0.2 with cloud,
// 1.35 clear). Both are at the model's own smoothed ground, not at a summit.
//
// Files: hourly to 5 days, then every 3 hours to 16 days (latest.json).
import type { GridRequest } from '../../core/geo/grid-request';
import type { GridField, PointSeries, VariableName } from '../../core/vocabulary';
import { readPointFast } from '../../render/openmeteo-starter/om-reader';
import { WORLD } from '../../core/sources/area';
import { fetchGridField } from './grid-field';
import { originators } from './models';
import { fetchRunMetadata, source as mapSource, stepFileUrl, type RunMetadata } from './run-metadata';

export const UV_MAP_MODEL = 'ncep_gfs013';
export const UV_VARIABLES: VariableName[] = ['uv_index', 'uv_index_clear_sky'];

export const source = {
  id: 'openmeteo-maps-uv',
  name: 'UV index (NOAA GFS via Open-Meteo)',
  short: 'GFS',
  label: 'NOAA GFS via Open-Meteo',
  provides: 'The Sun layer’s UV index, with clouds and for a clear sky',
  licence: `${originators.noaa.licence}; Open-Meteo’s files ${mapSource.licence}`,
  attribution: `${originators.noaa.attribution}, through Open-Meteo.com (CC BY 4.0)`,
  link: 'https://open-meteo.com/',
  kind: 'uv-model',
  variables: ['uv_index', 'uv_index_clear_sky'],
  area: WORLD,
  time: { kind: 'forecast', reachHours: 384, stepMinutes: 60, perDay: 4 },
  gridKm: 13,
  // Online only for now: saved areas keep the models' own files, and the Sun layer is not part of a save yet.
  offline: false,
} as const;

/**
 * Snow on the ground for the corrected UV (Kaden, Dec 13, 2026): HRDPS's
 * 2.5 km cells for its two days, then GFS's own. Both list snow_depth (m) in
 * their map files (checked Dec 13, 2026). One depth per cell, for the cell's
 * average height.
 */
export const SNOW_NEAR_MODEL = 'cmc_gem_hrdps';
export const fetchSnowRun = (fetchFn: typeof fetch = fetch): Promise<RunMetadata> => fetchRunMetadata(SNOW_NEAR_MODEL, fetchFn);

/** Snow depth over a box for one step, from either run. */
export const fetchSnowField = (run: RunMetadata, step: Date, req: GridRequest): Promise<GridField> => fetchGridField(run, step, ['snow_depth'], req);

export const fetchUvRun = (fetchFn: typeof fetch = fetch): Promise<RunMetadata> => fetchRunMetadata(UV_MAP_MODEL, fetchFn);

/** Whether the run's files carry the UV index. */
export const hasUv = (run: Pick<RunMetadata, 'variables'>): boolean => UV_VARIABLES.every((v) => run.variables.includes(v));

/** The run's step whose file holds the time: the last at or before it, within 3 hours; null outside the run. */
export function stepFor(run: Pick<RunMetadata, 'validTimes'>, t: Date): Date | null {
  let best: Date | null = null;
  for (const v of run.validTimes) if (v.getTime() <= t.getTime()) best = v;
  return best && t.getTime() - best.getTime() < 3 * 3_600_000 ? best : null;
}

/** UV over a box for one step: with the clouds, or for a clear sky. */
export async function fetchUvField(run: RunMetadata, step: Date, req: GridRequest, variable: 'uv_index' | 'uv_index_clear_sky' = 'uv_index'): Promise<GridField> {
  const f = await fetchGridField(run, step, [variable], req);
  return { ...f, label: { ...f.label, source: source.id, licence: source.licence, attribution: source.attribution, offline: false } };
}

/**
 * Hourly UV at one point for the given steps. Steps flagged `dark` (the sun
 * well below the horizon there) are 0 without reading their files: the model
 * gives 0 at night, and this saves most of the reads in winter.
 */
export async function fetchUvPoint(run: RunMetadata, steps: { time: Date; dark: boolean }[], lat: number, lon: number): Promise<PointSeries> {
  const lit = steps.filter((s) => !s.dark);
  const got = lit.length ? await readPointFast(run.model, lit.map((s) => stepFileUrl(run.model, run.referenceTime, s.time)), UV_VARIABLES, lat, lon) : {};
  const values: Partial<Record<VariableName, number[]>> = {};
  for (const v of UV_VARIABLES) {
    let k = 0;
    values[v] = steps.map((s) => (s.dark ? 0 : Math.max(0, got[v]?.[k++] ?? NaN)));
  }
  return {
    label: {
      source: source.id, model: run.model, run: run.referenceTime, gridKm: source.gridKm,
      licence: source.licence, attribution: source.attribution, fetchedAt: new Date(), offline: false,
    },
    lat, lon,
    times: steps.map((s) => s.time),
    stepHours: 1,
    values,
  };
}
