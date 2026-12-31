// Each map-file model's newest run as last read, shared by the forecast and the
// snow on the ground, so the same list is not asked for twice.
import { newerRunPossible } from '../../core/time/run-schedule';
import { fetchRunMetadata, type RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';

const latestRead = new Map<string, RunMetadata>();

/**
 * A model's newest run, asked again only once a newer run could be there
 * (core/time/run-schedule.ts; Data rule 1). Without signal it is always asked:
 * the answer (none) is what sends the app to its saved areas.
 */
export async function latestRun(mapModel: string, ask: () => Promise<RunMetadata> = () => fetchRunMetadata(mapModel)): Promise<RunMetadata> {
  const had = latestRead.get(mapModel);
  if (had?.completed && navigator.onLine && !newerRunPossible(mapModel, had.referenceTime, new Date())) return had;
  const got = await ask();
  latestRead.set(mapModel, got);
  return got;
}
