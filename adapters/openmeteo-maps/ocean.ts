// The world's currents and sea level from Open-Meteo's copy of Mercator
// Ocean's forecast (SMOC: tides, waves and the ocean's own currents together),
// 1/12°, about 8 km, hourly to 9 days, one run a day, out about 12 hours later.
//
// Checked Dec 26, 2026 from the build machine:
// - `data_spatial/meteofrance_currents`: a file per hour for the map, with
//   ocean_u_current, ocean_v_current (m/s, east and north) and
//   sea_level_height_msl (m); no value on land.
// - `data/meteofrance_currents/<variable>/chunk_<n>.om`: the same by place, 360
//   hours a file, [y, x, time], n = hours since 1970 / 360, rounded down, back
//   for years. One small read for two weeks at a place. The newest files are
//   written again with each run, so their address carries the run.
// - Sea level about its own middle against ECCC's GDSPS over 24 hours at 11
//   places in the seas round Canada: 3 to 24 cm apart at 9 of them, 60 cm in
//   Foxe Basin and 1 m in Ungava Bay, where the tide swings 5 and 10 m. In the
//   Bay of Fundy, the narrow straits of BC and other tight water it is too coarse.
import { WORLD } from '../../core/sources/area';
import type { BBox } from '../../core/geo/grid-request';
import { MEAN_FROM } from '../../core/geo/grid-request';
import type { Currents } from '../../core/tide/currents';
import type { Series } from '../../core/tide/series';
import { coveringRanges } from '../../render/openmeteo-starter';
import type { NativeBox } from '../../render/openmeteo-starter';
import { readBoxFast, readTimesAt, readWideBox } from '../../render/openmeteo-starter/om-reader';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import { fetchRunMetadata, source as mapSource, stepFileUrl, type RunMetadata } from './run-metadata';

const MODEL = 'meteofrance_currents', EAST = 'ocean_u_current', NORTH = 'ocean_v_current', LEVEL = 'sea_level_height_msl';
const H = 3_600_000, HOURS = 360;

export const source = {
  id: 'openmeteo-ocean',
  name: 'World currents and sea level (Mercator Ocean, via Open-Meteo)',
  provides: 'How the water runs outside ECCC’s forecasts, and the tide on the open sea',
  baseUrl: mapSource.baseUrl,
  licence: `Copernicus Marine Service licence; Open-Meteo’s files ${mapSource.licence}`,
  attribution: 'Generated using E.U. Copernicus Marine Service Information (doi.org/10.48670/moi-00016), through Open-Meteo.com (CC BY 4.0)',
  link: 'https://open-meteo.com/en/docs/marine-weather-api',
  kind: 'sea-model',
  variables: ['surface current', 'sea level'],
  area: WORLD,
  time: { kind: 'forecast', reachHours: 216, stepMinutes: 60, perDay: 1 },
  gridKm: 8,
  offline: false,
} as const;
/** Its squares, degrees. */
export const OCEAN_STEP = 1 / 12;

export const fetchOceanRun = (fetchFn: typeof fetch = fetch): Promise<RunMetadata> => fetchRunMetadata(MODEL, fetchFn);

/** The currents over a box at one hour; not a number on land. */
export async function fetchOceanCurrents(run: RunMetadata, t: Date, bbox: BBox, nx: number, ny: number): Promise<Currents> {
  const ranges = coveringRanges(MODEL, bbox), url = stepFileUrl(MODEL, run.referenceTime, t), mean = (bbox[3] - bbox[1]) / ny >= MEAN_FROM;
  const fit = (b: NativeBox) => regridAsync(b, [EAST, NORTH], bbox, nx, ny, mean, NaN, true);
  const got = mean ? await readWideBox(MODEL, url, [EAST, NORTH], ranges, fit) : await fit(await readBoxFast(MODEL, url, [EAST, NORTH], ranges));
  return { bbox: [...bbox], nx, ny, east: got[EAST]!, north: got[NORTH]! };
}

/** The files that hold the hours from one time to another. */
export function filesFor(variable: string, run: Date, from: number, to: number): { urls: string[]; from: number } {
  const first = Math.floor(from / H / HOURS), last = Math.floor(to / H / HOURS), base = mapSource.baseUrl.replace('data_spatial', 'data');
  return { from: first * HOURS * H, urls: Array.from({ length: last - first + 1 }, (_, k) => `${base}/${MODEL}/${variable}/chunk_${first + k}.om?run=${run.toISOString().slice(0, 13)}`) };
}

async function seriesOf(variable: string, run: RunMetadata, lat: number, lon: number, back: number, reach: number): Promise<Series | null> {
  const end = run.validTimes.at(-1)!.getTime(), f = filesFor(variable, run.referenceTime, back, end), got = await readTimesAt(MODEL, f.urls, lat, lon, reach);
  if (!got.length) return null;
  const values = Float32Array.from(got.flatMap((v) => [...v])).subarray(0, Math.round((end - f.from) / H) + 1);
  return { from: f.from, step: H, values };
}
/** The current at a place, hourly from `back` (ms) to the run's end; null where the forecast has no water within a square of it. */
export async function fetchOceanFlow(run: RunMetadata, lat: number, lon: number, back: number): Promise<{ east: Series; north: Series } | null> {
  const [east, north] = await Promise.all([EAST, NORTH].map((v) => seriesOf(v, run, lat, lon, back, 1)));
  return east && north ? { east, north } : null;
}
/** The sea's level at a place (m, tide and weather), hourly from `back` to the run's end; null on land and in water too narrow for it. */
export const fetchOceanLevel = (run: RunMetadata, lat: number, lon: number, back: number): Promise<Series | null> => seriesOf(LEVEL, run, lat, lon, back, 0);
