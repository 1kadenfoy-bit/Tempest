// The Summary layer's data (Kaden, Dec 15 2026, Rounds 7–9): the pin's series
// for every layer the Summary shows, read in one request as the precipitation
// layer reads (surface runs, amounts included), and the issued and own-data
// layers (avalanche, air quality, sun) asked for while the Summary is on the
// map. It replaced the press-and-hold summary window. Reads the shared state
// in app/state.ts.
import type { SnowRatio } from '../../core/precip/by-elevation';
import type { TripWeather } from '../routes/views';
import { clockNow } from '../data/api-cache';
import { S, app } from '../state';
import type { LayerSlots, PinData } from '../../layers/contract';
import type { PointSeries } from '../../core/vocabulary';
import { MODELS as REGISTRY, modelForMapModel, type ModelId } from '../../adapters/openmeteo-maps/models';
import { precipitation } from '../../layers/precipitation';
import { temperature } from '../../layers/temperature';
import { avalanche } from '../../layers/avalanche';
import { airQuality } from '../../layers/air-quality';
import { sun } from '../../layers/sun';
import { cameWhole, loadObserved, modelSeries, pinGroundNow, pinTimelineNow, stitch, STOPPED_STATUS, busyWords } from '../data/forecast';
import { retryDelay } from '../../core/time/retry';
import { needsSeries, unionNeeds } from './choice';
import { groundNear } from '../map/elevation';

/** The layers the Summary asks data for at every pin; the snow, tide, waves and rivers come with the card up (loadSummarySeries). */
const SHOWN = ['temperature', 'precipitation', 'wind', 'sun', 'avalanche', 'air-quality'];
/** On while the Summary is shown, or a layer with its own card (Routes: each key point's weather). */
const isOn = () => Boolean(S.active?.combines || S.active?.ownCard);
/** Redraw the Summary's card and the pin's label, while it is the layer on the map. */
export function refreshSummary(): void {
  if (!isOn()) return;
  if (!S.active.combines) { app.routesRedraw?.(); return; }
  document.body.dataset.summary = summarySeries && pinGroundNow() ? 'ready' : 'waiting';
  app.renderReadout();
  S.scrubber.refresh();
  app.scheduleDetails();
}
const summaryShown = (): LayerSlots[] => S.layers.filter((l) => SHOWN.includes(l.id));
/** Whether the Summary or a trip reads the pin's forecast now. */
export const summaryOn = (): boolean => isOn();
export const summaryWants = (l: LayerSlots) => isOn() && summaryShown().includes(l);
/** Which models the Summary's series comes from, for the card's footer. */
export function summaryModels(): string[] {
  return [...new Set(S.pinTimeline.segments.map((x) => REGISTRY[x.model as ModelId]?.label ?? x.model))];
}

let summarySeries: PointSeries | null = null;
let summaryState: 'loading' | 'ready' | 'busy' | 'stopped' | 'outside' = 'loading';
let summaryFor = '';
let summarySeq = 0;
const summaryRetry = { timer: 0, tries: 0, key: '' };

/**
 * The pin's series for every strip at once: one request a model carrying what
 * they all need, read as the precipitation layer reads (surface runs, amounts
 * included). The HRDPS part is the very request the sheet makes, so it comes
 * from memory or the phone's cache, not the network.
 */
export async function loadSummarySeries() {
  if (!isOn()) return;
  const shown = summaryShown();
  if (shown.includes(avalanche)) S.avy.load();
  // The AQHI is on the pulled-up card only: asked once the card is up, not on every pin move (Data rule 1, the server budget).
  if (S.active.combines && S.sheet?.get() === 'up') {
    if (shown.includes(airQuality)) void S.air.forSummary();
    // The tiles that are there only where the pin has them.
    for (const part of [S.snow, S.tide, S.waves, S.rivers]) void part.forSummary();
  }
  if (shown.includes(sun) && S.active !== sun) void S.sun.forSummary();
  if (!needsSeries(shown)) { refreshSummary(); return; }
  const p = S.pin.get();
  if (!S.run || !p || !pinTimelineNow().segments.length) return; // loadRun asks again once the run is in
  void loadObserved();
  void app.loadPinGround();
  const union: LayerSlots = { ...precipitation, id: 'summary', pinNeeds: [...new Set([...unionNeeds(shown).variables, 'snow_depth' as const])] };
  const tlKey = S.pinTimeline.segments.map((x) => `${x.model}@${x.run.toISOString()}`).join(',');
  const key = `summary|${union.pinNeeds.join(',')}|${tlKey}|${p.lat.toFixed(4)},${p.lng.toFixed(4)}|${S.usingSaved}`;
  const mine = ++summarySeq;
  clearTimeout(summaryRetry.timer);
  const cached = S.store.get(key);
  if (cached) { summarySeries = cached; summaryFor = key; summaryState = 'ready'; refreshSummary(); return; }
  if (summaryFor !== key) { summarySeries = null; summaryFor = key; summaryState = 'loading'; refreshSummary(); }
  const segs = S.pinTimeline.segments;
  const parts: (PointSeries | null)[] = segs.map(() => null);
  const update = (part: PointSeries) => {
    if (mine !== summarySeq) return;
    parts[0] = part;
    summarySeries = stitch(parts);
    summaryState = 'ready';
    refreshSummary();
  };
  try {
    parts[0] = await modelSeries(union, segs[0]!.model as ModelId, true, p.lat, p.lng, update, update);
  } catch (err) {
    if (mine !== summarySeq) return;
    console.warn('no series for the forecast summary', err);
    summaryState = S.usingSaved ? 'outside' : retrySummary(key) ? 'busy' : 'stopped';
    refreshSummary();
    return;
  }
  if (mine !== summarySeq) return;
  summarySeries = stitch(parts);
  summaryState = 'ready';
  refreshSummary();
  await Promise.all(segs.slice(1).map(async (seg, k) => {
    parts[k + 1] = await modelSeries(union, seg.model as ModelId, false, p.lat, p.lng).catch((err) => { console.warn(`no ${seg.model} series for the summary`, err); return null; });
  }));
  if (mine !== summarySeq) return;
  summarySeries = stitch(parts);
  // Kept only when whole; a stretch that did not come is asked for again while the window is open.
  if (parts.every(cameWhole)) { if (summarySeries) S.store.put(key, summarySeries); summaryRetry.tries = 0; }
  else if (!S.usingSaved) retrySummary(key);
  refreshSummary();
}
/**
 * Ask again for what did not come, backing off, and stop after a few tries
 * (core/time/retry.ts, Data rule 1); false once stopped. Another place, run
 * or choice of strips starts afresh.
 */
export function retrySummary(key: string): boolean {
  if (summaryRetry.key !== key) { summaryRetry.key = key; summaryRetry.tries = 0; }
  clearTimeout(summaryRetry.timer);
  const backoff = retryDelay(summaryRetry.tries++);
  if (backoff === null) return false;
  const delay = Math.max(backoff, S.profiles.apiRetryAt - clockNow() + 500);
  summaryRetry.timer = window.setTimeout(() => void loadSummarySeries(), delay);
  return true;
}

/** The pin as the Summary's sections read it: its own series, height, observations and ground. */
export function summaryPin(): PinData {
  return { series: summarySeries, elevation: app.pinHeight(), observed: S.observed, ground: pinGroundNow() };
}

/** Where the pin is. */
export const summaryPlace = (): { lat: number; lng: number } | null => { const p = S.pin.get(); return p ? { lat: p.lat, lng: p.lng } : null; };

/** The app's own name for the model a series comes from: its label has the service's. */
const modelOf = (s: PointSeries): ModelId | undefined => (modelForMapModel(s.label.model)?.id ?? (s.label.model in REGISTRY ? s.label.model as ModelId : undefined));
/** The forecast model's own ground at the pin (m); null until it is known. */
export const summaryGround = (s: PointSeries): number | null => pinGroundNow()?.[modelOf(s) ?? ''] ?? null;
/** The snow ratio chosen on Precipitation, so a trip's snow agrees with the layer's. */
const snowRatio = () => app.settingsFor(precipitation).ratio as SnowRatio | undefined;
/** That series and the model's ground, for the page of a trip whose high point the pin is on; null until it is the pin's own. */
export function tripWeather(): TripWeather | null {
  const p = S.pin.get();
  if (!summarySeries || !p || !summaryFor.includes(`|${p.lat.toFixed(4)},${p.lng.toFixed(4)}|`)) return null;
  // The amounts can come before the rest: a page of a trip waits for the temperature.
  if (!summarySeries.values.temperature_2m?.some(Number.isFinite)) return null;
  // And for the models' ground: without it a ridge would show its valley's wind.
  if (!pinGroundNow()) return null;
  return { series: summarySeries, ground: summaryGround(summarySeries) ?? Math.max(0, p.elevation ?? 0), ratio: snowRatio() };
}
/** Why there is none, in words. */
export const tripWaiting = (): string => summaryStatus(temperature) || 'Loading the forecast…';
/** The forecast at a place the pin is not on, for the next trip's picture; null when it does not come. */
export async function weatherAtPlace(lng: number, lat: number, height: number): Promise<TripWeather | null> {
  const segs = pinTimelineNow().segments;
  if (!S.run || !segs.length) return null;
  const layer: LayerSlots = { ...precipitation, id: 'summary', pinNeeds: [...new Set([...unionNeeds(summaryShown()).variables, 'snow_depth' as const])] };
  try {
    const parts = await Promise.all(segs.map((s, k) => modelSeries(layer, s.model as ModelId, k === 0, lat, lng).catch((err) => { console.warn(`no ${s.model} forecast for the next trip`, err); return null; })));
    const series = stitch(parts);
    if (!series) return null;
    const model = modelOf(series);
    return { series, ground: model ? await groundNear(lng, lat, REGISTRY[model].gridKm).catch(() => Math.max(0, height)) : Math.max(0, height), ratio: snowRatio() };
  } catch (err) { console.warn('no forecast for the next trip', err); return null; }
}

/** A section's state in plain words ('' when it can be drawn). */
export function summaryStatus(l: LayerSlots): string {
  if (!l.pinNeeds.length) return '';
  if (!S.run && document.body.dataset.run === 'error') return 'Could not reach the weather data';
  if (summaryState === 'outside') return 'The pin is outside the saved areas';
  if (!summarySeries) return summaryState === 'busy' ? `The ${busyWords()}` : summaryState === 'stopped' ? STOPPED_STATUS : 'Loading the pin’s forecast…';
  // The wind at the pin needs the models' ground: the numbers come once, together (Kaden, Dec 21 2026).
  if (!pinGroundNow()) return 'Loading the pin’s forecast…';
  const values = summarySeries.values;
  if (l.pinNeeds.some((v) => values[v]?.some(Number.isFinite))) return '';
  return S.usingSaved ? `${l.title} is not saved for this area` : `${l.title} still coming · the forecast service is slow or busy`;
}
