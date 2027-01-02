// The pin's series from the same map files the map draws, so map and tap
// agree. Reads only the bytes around the point.
import { type PointSeries, type VariableName } from '../../core/vocabulary';
import { readHoursAt, readPoint } from './hours';
import { source, type RunMetadata } from './run-metadata';

/** Grid spacing of the models this adapter offers. */
export const MODELS: Record<string, { label: string; gridKm: number }> = {
  cmc_gem_hrdps: { label: 'HRDPS', gridKm: 2.5 },
  ncep_gfs013: { label: 'GFS', gridKm: 13 },
};

export async function fetchPointSeries(run: RunMetadata, variables: VariableName[], lat: number, lon: number): Promise<PointSeries> {
  // The run's first file is the analysis, with no accumulated amounts yet.
  const steps = run.validTimes.slice(1), start = run.validTimes[0]!.getTime(), last = steps.at(-1)!.getTime();
  // A long model's later steps hold three hours or more: every hour its own amount where the files have it, as the point service gives.
  const hours = Array.from({ length: Math.round((last - start) / 3_600_000) }, (_, k) => new Date(start + (k + 1) * 3_600_000));
  const byHour = steps.length < hours.length ? await readHoursAt(run, hours, variables, lat, lon) : null;
  const times = byHour ? hours : steps;
  // The files by hour hold what fell since the step before, in full (checked Jan 2, 2027: until then a three-hour
  // step was taken for an hourly rate, and rain past GDPS's 84th hour came out three times too high).
  const values = byHour ?? await readPoint(run, steps, variables, lat, lon);
  return {
    label: {
      source: source.id,
      model: run.model,
      run: run.referenceTime,
      gridKm: MODELS[run.model]?.gridKm ?? NaN,
      licence: source.licence,
      attribution: source.attribution,
      fetchedAt: new Date(),
      offline: source.offline,
    },
    lat,
    lon,
    times,
    stepHours: 1,
    values: values as PointSeries['values'],
  };
}
