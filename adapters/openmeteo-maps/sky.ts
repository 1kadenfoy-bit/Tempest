// Sunshine and cloud at one point, for the feels-like's Sky part (Dec 20,
// 2026): shortwave_radiation (W/m², direct and diffuse on flat ground, the
// mean over the hour before each step) and cloud_cover (%). Every model the
// app uses has both, in the point service and in its map files' latest.json
// (map files checked Dec 20, 2026: HRDPS, HRDPS West, RDPS, GDPS, ECMWF IFS,
// HRRR, GFS). Read only when a feels-like model that uses the sky is picked.
import { readPointFast } from '../../render/openmeteo-starter/om-reader';
import { fetchApiSeries } from '../openmeteo-api/point-series';
import { stepFileUrl } from './run-metadata';

export const SKY_VARIABLES = ['shortwave_radiation', 'cloud_cover'] as const;

export interface SkyPoint { times: Date[]; shortwave: number[]; cloud: number[] }

const tidy = (times: Date[], sw: (number | undefined)[], cc: (number | undefined)[]): SkyPoint => ({
  times,
  shortwave: times.map((_, i) => { const x = sw[i]; return x !== undefined && Number.isFinite(x) ? Math.max(0, x) : NaN; }),
  cloud: times.map((_, i) => { const x = cc[i]; return x !== undefined && Number.isFinite(x) ? Math.min(1, Math.max(0, x / 100)) : NaN; }),
});

/** From the point service: one request for every step of the run. */
export async function fetchSkyApi(mapModel: string, run: Date, times: Date[], lat: number, lon: number, fetchFn: typeof fetch): Promise<SkyPoint> {
  const [s] = await fetchApiSeries(mapModel, run, [...SKY_VARIABLES], [{ lat, lon }], times, fetchFn, [times[0]!, times[times.length - 1]!]);
  return tidy(times, s?.values.shortwave_radiation ?? [], s?.values.cloud_cover ?? []);
}

/** From the run's map files: one file per step (slower; used when the point service does not answer). */
export async function fetchSkyFiles(mapModel: string, run: Date, times: Date[], lat: number, lon: number): Promise<SkyPoint> {
  const got = await readPointFast(mapModel, times.map((t) => stepFileUrl(mapModel, run, t)), [...SKY_VARIABLES], lat, lon);
  return tidy(times, got.shortwave_radiation ?? [], got.cloud_cover ?? []);
}
