// Which weather the Snow layer asks for around the map: the model picked by
// hand, or on Auto the forecast service's own blend of the area's makers
// (ECCC's HRDPS, then RDPS, then GDPS over Canada), the same models the pin
// joins. One request gives every hour, past two days included.
import { MODELS, type ModelId } from '../../adapters/openmeteo-maps/models';
import { S } from '../state';
import { modelChoice } from '../data/forecast';
import { snow } from '../../layers/snow';
import type { Weather } from './map-snow';

/** Each maker's models, blended by the service. */
const BLENDS: [maker: string, blend: string][] = [['cmc_', 'gem_seamless'], ['ncep_', 'gfs_seamless'], ['dwd_', 'icon_seamless']];

export function snowWeather(): Weather | null {
  const first = S.timeline.segments[0], last = S.timeline.steps.at(-1);
  if (!first || !last || S.usingSaved) return null;
  const own = MODELS[first.model as ModelId].mapModel;
  const blend = modelChoice(snow) === 'auto' ? BLENDS.find(([maker]) => own.startsWith(maker))?.[1] : undefined;
  return { model: blend ?? own, run: first.run, from: S.pastSteps[0] ?? S.timeline.steps[0]!, to: last };
}
