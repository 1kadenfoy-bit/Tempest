// Sunshine and cloud at the pin, for the feels-like's Sky part (Dec 20,
// 2026), from the same runs as the pin's weather, only while the temperature
// layer shows a feels-like model that uses the sky (the Simple one does not).
// One point-service request per model; where it does not answer, the map
// files for the next two days (a file per hour is slow). A step with no sky
// shows a dash for Sky, and the rest is worked out in the shade. The Snow layer
// reads it too, for what the sun melts, from the first hour of the past.
import { S, app } from '../state';
import { MODELS as REGISTRY, type ModelId } from '../../adapters/openmeteo-maps/models';
import { fetchSkyApi, fetchSkyFiles, type SkyPoint } from '../../adapters/openmeteo-maps/sky';
import { cachedFetch } from './api-cache';
import { failureReason } from './kept-fetch';

let skyKey = '';
/** How far ahead the map files are read when the point service does not answer (hours). */
const FILES_HOURS = 48;

/** Whether the shown layer wants the sky at the pin now. */
function wanted(): boolean {
  if (S.active?.sunshine) return true;
  if (S.active?.id !== 'temperature') return false;
  const m = app.settingsFor(S.active).feels;
  return typeof m === 'string' && m !== 'simple';
}

export async function loadPinSky(): Promise<void> {
  const p = S.pin?.get();
  if (!p || !wanted() || S.usingSaved) return;
  const segs = S.pinTimeline.segments.filter((s) => REGISTRY[s.model as ModelId]);
  if (!segs.length) return;
  const past = S.active.sunshine ? S.pastSteps : [];
  const key = `${past.length}|${p.lat.toFixed(4)},${p.lng.toFixed(4)}|${segs.map((s) => `${s.model}@${s.run.toISOString()}`).join(',')}`;
  if (key === skyKey) return;
  skyKey = key;
  S.pinSky = undefined;
  try {
    const soon = Date.now() + FILES_HOURS * 3_600_000;
    const parts = await Promise.all(segs.map(async (s, k) => {
      const model = REGISTRY[s.model as ModelId].mapModel;
      try {
        return await fetchSkyApi(model, s.run, k ? s.steps : [...past, ...s.steps], p.lat, p.lng, cachedFetch(s.run));
      } catch (err) {
        console.warn('sky at the pin: point service', s.model, failureReason(err));
      }
      const near = s.steps.filter((t) => t.getTime() <= soon);
      return near.length ? fetchSkyFiles(model, s.run, near, p.lat, p.lng).catch((err: unknown) => { console.warn('no sky at the pin', s.model, failureReason(err)); return null; }) : null;
    }));
    if (key !== skyKey) return;
    const got = parts.filter((x): x is SkyPoint => x !== null);
    S.pinSky = got.length ? { times: got.flatMap((x) => x.times), shortwave: got.flatMap((x) => x.shortwave), cloud: got.flatMap((x) => x.cloud) } : undefined;
  } catch (err) {
    if (key === skyKey) skyKey = '';
    console.warn('no sky at the pin', err);
    return;
  }
  document.body.dataset.pinSky = S.pinSky ? 'ready' : 'none';
  app.renderReadout();
  S.scrubber.refresh();
  app.scheduleDetails();
}
