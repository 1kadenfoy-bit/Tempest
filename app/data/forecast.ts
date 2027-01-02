// The forecast behind every weather layer (Data section): each model's newest
// run, the time line joining the models (the chosen one, then the chain), and
// the pin's series along it, live or from a saved area. Moved out of
// app/main.ts; it reads and sets the shared state in app/state.ts.
import { clockNow } from './api-cache';
import { groundBetween, leansOver, onScreen } from '../map/on-screen';
import { S, app, $ } from '../state';
import type { LayerSlots } from '../../layers/contract';
import { isAmount, PROFILE_RH_VARIABLES, PROFILE_VARIABLES, WIND_LEVEL_VARIABLES, type PointSeries, type VariableName } from '../../core/vocabulary';
import { buildTimeline, segmentAt, type Timeline } from '../../core/time/timeline';
import { runTooOld } from '../../core/time/run-age';
import { areaContains, areaParts } from '../../core/offline/saved-area';
import { formatWhen } from '../../core/units/format';
import { MODELS as REGISTRY, modelForMapModel, type ModelId } from '../../adapters/openmeteo-maps/models';
import { autoChain, catalogue, chainAt, menuModels, modelCoversAt } from './catalogue';
import type { Area } from '../../core/sources/area';
import type { Box } from '../../core/sources/area';
import { MODELS, fetchPointSeries } from '../../adapters/openmeteo-maps/point-series';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { latestRun } from './latest-run';
import { OutsideModelError, fetchApiRun } from '../../adapters/openmeteo-api/point-series';
import * as hrdpa from '../../adapters/eccc-geomet/hrdpa';
import * as usRain from '../../adapters/nws-rfc-precip/observed';
import { areaContains as areaHolds, boxOfBounds, coverage, touches } from '../../core/sources/area';
import * as precip from '../../layers/precipitation';
import { WIND_NEEDS } from '../../layers/wind';
import { airQuality } from '../../layers/air-quality';
import { sampleNative } from '../../render/openmeteo-starter';
import { groundNear } from '../map/elevation';
import { fetchModelGround } from '../../adapters/openmeteo-maps/cloud-air';
import { loadSavedWeather, savedStep } from '../offline/saved-areas';
import { SURFACE_VARIABLES } from './profile-source';
import { savedOnlyActive } from './connection';
import { retryDelay } from '../../core/time/retry';
import { joinProfile } from '../../core/temperature/join-profile';
import { stopwatch } from '../../core/perf/stopwatch';
import { loadPinSky } from './pin-sky';
import { distanceKm } from '../../core/stations/stations';

/** Layers read from the pressure-level profile (GDPS's separate profile files, its 3-hourly steps). */
export const usesProfile = (l: LayerSlots) => !!l.profile;
/**
 * What the pin's series asks for beyond the profile, for every layer at once:
 * one request serves them all, so switching layers needs no new download.
 */
let pinExtraOnce: VariableName[] | null = null;
export const pinExtra = (): VariableName[] => (pinExtraOnce ??= [...new Set(S.layers.flatMap((l) => l.pinNeeds.filter((v) => !isAmount(v))))]);
/** The feels-like map: 2 m air and humidity, and the wind by height. */
const FEELS_VARIABLES: VariableName[] = [...SURFACE_VARIABLES, ...WIND_LEVEL_VARIABLES, 'wind_direction_10m'];
/** What each layer's map nodes need beyond the levels' heights: only that, since the API's limits count variables. */
export const nodeNeeds = (l: LayerSlots, feels = false): VariableName[] =>
  l.id === 'wind' ? WIND_NEEDS.filter((v) => !v.startsWith('temperature_'))
  : l.id === 'temperature' ? [...PROFILE_VARIABLES.filter((v) => v.startsWith('temperature_')), ...(feels ? FEELS_VARIABLES : [])]
  : [...PROFILE_VARIABLES.filter((v) => v.startsWith('temperature_')), ...PROFILE_RH_VARIABLES];
/** The model chosen for a layer by hand, or 'auto' (nothing chosen yet is Auto). */
export const modelChoice = (l: LayerSlots): string => S.prefs.layerModels[l.id] ?? 'auto';
/**
 * The model menu's models for a layer (task 6): the screen's chain, with
 * ECMWF IFS before the world model; only those that carry what the layer
 * needs (temperature and wind need the height profile). Over BC, as in v8 04:
 * HRDPS, RDPS; then ECMWF IFS, GDPS.
 */
export const modelsFor = (l: LayerSlots, chain: readonly ModelId[] = S.viewChain ?? autoChain()): ModelId[] =>
  menuModels(chain).filter((m) => !usesProfile(l) || REGISTRY[m].profile);

/**
 * The box on screen, for Auto by area: west, south, east, north, with the
 * west past the east where the view crosses the 180° line; the whole width
 * when the view goes round the Earth (the globe zoomed out).
 */
export function viewBox(): Box {
  return boxOfBounds(onScreen(S.map));
}

/**
 * The part of the screen where the map shows: below the top bar, above the
 * bottom sheet (the map's padding) and the map's credits. The words naming the sources on screen use
 * it, so a line hidden under the sheet is not called "beyond the line" (Dec 5).
 */
export function shownBox(): Box {
  const m = S.map;
  const all = onScreen(m);
  if (all.getEast() - all.getWest() >= 359) return boxOfBounds(all);
  const c = m.getCanvas();
  const r = c.getBoundingClientRect();
  const top = Math.max(0, (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? r.top) - r.top);
  // Above the card (the border's labels use the same room).
  const bottom = Math.max(top + 1, c.clientHeight - (m.getPadding().bottom ?? 0));
  if (leansOver(m)) {
    const [w, south, e, north] = groundBetween(m, top, bottom);
    return boxOfBounds({ getWest: () => w, getEast: () => e, getSouth: () => south, getNorth: () => north });
  }
  const lats = (y: number) => [0, c.clientWidth / 2, c.clientWidth].map((x) => m.unproject([x, y]).lat).filter(Number.isFinite);
  const north = Math.max(...lats(top)), south = Math.min(...lats(bottom));
  if (!Number.isFinite(north) || !Number.isFinite(south) || south >= north) return boxOfBounds(all);
  return boxOfBounds({ getWest: () => all.getWest(), getEast: () => all.getEast(), getSouth: () => south, getNorth: () => north });
}

/**
 * The sources of observed past precipitation: ECCC's analysis in Canada, the
 * river forecast centres' in the US (Kaden, Dec 27: the US as Canada).
 */
const OBSERVED = [hrdpa, usRain];
const observedAtPoint = (lon: number, lat: number) => OBSERVED.find((o) => areaHolds(o.source.area, lon, lat));

/**
 * Whether observed past precipitation exists where the scrubber looks (globe
 * task 10): at the pin, and with no pin where the screen touches a country
 * that has it.
 */
export function observedHere(): boolean {
  const p = S.pin?.get();
  if (p) return !!observedAtPoint(p.lng, p.lat);
  return !S.map || OBSERVED.some((o) => touches(o.source.area, S.viewBox ?? viewBox()));
}
/** The scrubber's past as last built: when it changes (the pin or the map crossed the border), the time line is built again. */
let pastWas = true;
export function pastMoved(): void {
  if (S.usingSaved || observedHere() === pastWas || !S.timeline) return;
  if (S.active.frames || S.active.ownHours) return;
  rebuildTimeline();
  app.renderRunAge();
  void app.updateFills();
}

/** A run counts as missing when it is too old (task 6; core/time/run-age.ts). Saved runs keep their age instead. */
const fresh = (m: ModelId, r: RunMetadata | undefined): RunMetadata | undefined =>
  r && (S.usingSaved || !runTooOld(r.referenceTime, new Date(), REGISTRY[m].runsPerDay)) ? r : undefined;
/** A model's run to show (fresh, or saved): its height-data run for the profile layers (GDPS's own 3-hourly files), else its surface run. */
export const runFor = (m: ModelId, forProfile: boolean): RunMetadata | undefined => fresh(m, forProfile ? S.profileRuns[m] ?? S.runs[m] : S.runs[m]);
/** Whether a model's run is too old to show (the menu says so). */
export const tooOld = (m: ModelId): boolean => !!S.runs[m] && !fresh(m, S.runs[m]);

/**
 * Auto by area (task 6): when the map comes to rest, the screen's chain is
 * chosen again, keeping the model that led while it still holds the screen.
 * Runs not yet read for its models are asked for; the time line, the map
 * and the pin follow when anything changed.
 */
export function viewSettled(): void {
  if (!S.map) return;
  const box = viewBox();
  S.viewBox = box;
  pastMoved();
  const next = S.usingSaved ? S.viewChain : autoChain(box, S.viewChain[0]);
  // A model picked by hand stands alone wherever the view goes (Dec 5): only Auto's chain can change the time line.
  const same = next.join(',') === S.viewChain.join(',');
  S.viewChain = next;
  // Runs not read yet: asked for first, then the choice is made again with them.
  if (needsRuns()) { rebuildAfterRuns = true; void loadRun().then(() => viewSettled()); return; }
  // Nothing changed: no rebuild (it would redraw the map and the chart at every rest).
  if (same && !rebuildAfterRuns) return;
  const afterRuns = rebuildAfterRuns;
  rebuildAfterRuns = false;
  // These keep their own time line; the freezing and snow lines over them waited for the runs.
  if (S.active.frames || S.active.ownHours) { if (afterRuns) void app.updateFills(); return; }
  const was = S.timeline.segments.map((x) => x.model).join(',');
  rebuildTimeline();
  // The fill waited for these runs (runsPending): drawn now, whatever they brought.
  if (S.timeline.segments.map((x) => x.model).join(',') === was) { if (afterRuns) void app.updateFills(); return; }
  app.renderRunAge();
  void app.updateFills();
  void loadSeries();
}
/** Set while runs are asked for a new chain: the next settle rebuilds even if the chain did not change since. */
let rebuildAfterRuns = false;

/**
 * Models whose newest run has not been asked for yet: the screen's and the
 * pin's chains, every chained model that reaches the view (Auto fills in
 * from the next best model spot by spot, Dec 5), and the hand choices.
 * The menu asks for all of them when it opens (allModels).
 */
const asked = new Set<ModelId>();
function wantedModels(): ModelId[] {
  const p = S.pin?.get();
  const hand = S.layers?.map((l) => S.prefs.layerModels[l.id]).filter((m): m is ModelId => !!m && m in REGISTRY) ?? [];
  const box = S.viewBox;
  // Other chains' models fill in only where the screen reaches past the view's first model: asked
  // for then, not while it covers the whole screen (Data rule 1: no run checks for models not shown).
  const first = S.viewChain[0] as ModelId | undefined;
  const past = !!box && (!first || !(first in REGISTRY) || coverage(areaOfModel(first), box) < 0.999);
  const reaching = box && past ? chainedModels().filter((m) => touches(areaOfModel(m), box)) : [];
  // The best model at each part of the screen, even when a coarser one covers it all (HRRR south of
  // the border, under RDPS): Auto draws each spot from its best model (Interface rule 36).
  const best = box ? bestAcross(box) : [];
  return [...new Set<ModelId>([...S.viewChain, ...(p ? chainAt(p.lng, p.lat) : []), ...best, ...reaching, ...hand])];
}
/** The first model of Auto's chain at a 5 × 5 spread of places over the box. */
function bestAcross(box: Box): ModelId[] {
  const [w, s, e, n] = box;
  const east = e < w ? e + 360 : e;
  const out: ModelId[] = [];
  for (let i = 0; i < 5; i += 1) for (let j = 0; j < 5; j += 1) {
    const lon = w + ((east - w) * (i + 0.5)) / 5, lat = s + ((n - s) * (j + 0.5)) / 5;
    const first = chainAt(lon > 180 ? lon - 360 : lon, lat)[0];
    if (first) out.push(first);
  }
  return out;
}
/** Every model of the layers' menus. */
export const allModels = (): ModelId[] => Object.keys(REGISTRY) as ModelId[];
/** The newest run of every model, for the source menu's ages (Dec 5: "check every listed model's latest run when the menu opens"); only those not asked yet. */
export async function checkAllRuns(): Promise<void> {
  if (S.usingSaved || savedOnlyActive()) return;
  const ids = allModels().filter((m) => !asked.has(m));
  if (!ids.length) return;
  const next = await fetchAllRuns(ids).catch(() => ({ surface: {}, profile: {} }));
  S.runs = { ...S.runs, ...next.surface };
  S.profileRuns = { ...S.profileRuns, ...next.profile };
}
const needsRuns = () => !S.usingSaved && wantedModels().some((m) => !asked.has(m));
/**
 * Runs the screen needs and has not asked for yet (a model past the view's first one comes into view):
 * the fill waits for them, then is drawn once with every model, not first without them (fewer requests, Data rule 1).
 */
export const runsPending = (): boolean => needsRuns();

/** The run covering time t on the time line; for temperature, GDPS's profile run (its own steps). */
export function runAt(t: Date, forProfile = usesProfile(S.active)): RunMetadata | null {
  const seg = segmentAt(S.timeline, t);
  if (!seg) return null;
  const m = seg.model as ModelId;
  return (forProfile ? S.profileRuns[m] : undefined) ?? S.runs[m] ?? null;
}

/** Hours of the week's past to show before the run (the strip starts two days back). */
export const PAST_HOURS = 48;
/** The time the map shows for cursor time t: before the forecast starts, its first hour. */
export function mapTime(t: Date): Date {
  const first = S.timeline.steps[0];
  return first && t < first ? first : t;
}

/**
 * The order of models for a chain and the hand choice. A model picked by hand
 * is the only one, everywhere and at every time (Kaden, Dec 5): no stand-in
 * where it does not reach, no hand-over down the chain after its last hour.
 * The time line ends where it ends; the map is grey outside its area. Any
 * model can be picked for any weather layer.
 */
function orderOf(chain: readonly ModelId[], canUse: (m: string) => boolean, choice: string): string[] {
  if (choice !== 'auto' && choice in REGISTRY) return [choice];
  return chain.filter(canUse);
}
/** A model's area (its grid's outline). */
const areaOfModel = (m: string): Area => catalogue().sources.find((s) => s.kind === 'model' && s.id === m)?.area ?? { name: m, rings: [] };
/** The models in Auto's chains (ECMWF IFS is in none: picked by hand only). */
const chainedModels = (): ModelId[] => [...new Set(catalogue().chains.flatMap((c) => c.models))].filter((m): m is ModelId => m in REGISTRY);
/** A model picked by hand that does not reach the place: null when Auto, or when it does. */
export function handOutside(l: LayerSlots, lon: number, lat: number): ModelId | null {
  const c = modelChoice(l);
  return c in REGISTRY && !modelCoversAt(c, lon, lat) ? (c as ModelId) : null;
}
const timelineOf = (order: readonly string[], runFor: (m: ModelId) => RunMetadata | undefined): Timeline => buildTimeline(order, Object.fromEntries(order.map((m) => {
  const r = runFor(m as ModelId);
  return [m, r ? { model: m, run: r.referenceTime, times: r.validTimes } : null];
})));

/**
 * Join the models for the active layer into one time line, and set the
 * cursor's steps to it: the screen's chain for the map (Auto by area, task
 * 6), and the pin's own chain for the pin (the same, unless the pin sits
 * where other models are best).
 */
function rebuildTimelineUntimed(pinOnly = false) {
  const layer = S.active;
  const forProfile = usesProfile(layer);
  const runFor = (m: ModelId) => fresh(m, forProfile ? S.profileRuns[m] ?? S.runs[m] : S.runs[m]);
  const choice = modelChoice(layer);
  const canUse = (m: string) => m in REGISTRY && (!forProfile || REGISTRY[m as ModelId].profile);
  const view = orderOf(S.viewChain, canUse, choice);
  S.timeline = timelineOf(view, runFor);
  const p = S.pin?.get();
  const pin = p ? orderOf(chainAt(p.lng, p.lat), canUse, choice) : view;
  // The same models and runs as the map's: the very same time line (the card then names one model, as before).
  const pinLine = p && pin.join(',') !== view.join(',') ? timelineOf(pin, runFor) : S.timeline;
  const segs = (tl: Timeline) => tl.segments.map((x) => `${x.model}@${x.run.toISOString()}`).join(',');
  S.pinTimeline = segs(pinLine) === segs(S.timeline) ? S.timeline : pinLine;
  S.pinPlace = p ? `${p.lat.toFixed(4)},${p.lng.toFixed(4)}` : '';
  // For tests: the pin's own models when they differ from the map's (the details card names them).
  document.body.dataset.pinModels = S.pinTimeline === S.timeline ? '' : S.pinTimeline.segments.map((x) => x.model).join(',');
  if (pinOnly) return;
  // For tests: the map's time line, first and last forecast hour and its models (a model picked by hand ends where it ends, Dec 5).
  document.body.dataset.timeline = S.timeline.steps.length ? `${S.timeline.segments.map((x) => x.model).join(',')}|${S.timeline.steps[0]!.toISOString()}|${S.timeline.steps[S.timeline.steps.length - 1]!.toISOString()}` : '';
  S.run = S.timeline.segments[0] ? S.runs[S.timeline.segments[0].model as ModelId] ?? null : null;
  // The week's past, hour by hour, before the forecast's first step: the pin
  // has it (earlier runs, observed precipitation), the map does not. Outside
  // Canada and the US the scrubber starts at the model's first hour (globe
  // task 10): nobody's observed past precipitation is read there.
  const firstStep = S.timeline.steps[0];
  pastWas = observedHere();
  const pastHours = layer.pastHours ?? PAST_HOURS;
  S.pastSteps = firstStep && !S.usingSaved && pastWas ? Array.from({ length: pastHours }, (_, k) => new Date(firstStep.getTime() - (pastHours - k) * 3_600_000)) : [];
  // For tests: how many hours of past the scrubber reaches (0 where no country's observed rain is read).
  document.body.dataset.pastSteps = String(S.pastSteps.length);
  // An observed layer (radar): the one cursor steps through its frames instead.
  if (S.active.frames) { app.setFrameSteps(); return; }
  // Air quality: its source's own hours.
  // Outside ECCC's area it has no hours: the cursor steps through the forecast's, so the time and the details still work.
  if (S.active.id === airQuality.id) { S.cursor.setSteps(S.air.outside() ? S.timeline.steps : S.air.steps(), S.cursor.time ?? new Date()); S.scrubber.setTimeline({ seams: [] }); return; }
  // Tides: a day back, and as far as the sea's forecast goes; Waves alike. Rivers: three days back, and as far as theirs.
  if (S.active.ownHours) { S.cursor.setSteps((S.active.id === 'rivers' ? S.rivers : S.active.id === 'waves' ? S.waves : S.tide).steps(), S.cursor.time ?? new Date()); S.scrubber.setTimeline({ seams: [] }); return; }
  S.cursor.setSteps([...S.pastSteps, ...S.timeline.steps], S.cursor.time ?? new Date());
  S.scrubber.setTimeline({
    // The Map layer has no weather: the time bar moves the time only, so no model hand-overs are marked.
    seams: layer.mapOnly ? [] : S.timeline.seams.map((x) => ({ time: x.time, label: REGISTRY[x.to as ModelId]?.label ?? x.to })),
    // A model picked by hand: the week strip says whose end it is ("Beyond HRDPS", Dec 5).
    beyond: choice in REGISTRY ? REGISTRY[choice as ModelId].label : null,
  });
}

/** The pin's models follow it: a pin moved where other models are best gets its own time line. */
function pinMoved(): boolean {
  const p = S.pin?.get();
  return !!p && S.pinPlace !== `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
}
/** The pin's time line for where the pin is now. */
export function pinTimelineNow(): Timeline {
  if (pinMoved()) rebuildTimeline(true);
  return S.pinTimeline;
}

/** Where the pin is, as the ground's key begins. */
const groundPlace = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}|`;
/** Each model's own ground at the pin, by model; null until it is read for where the pin is now. */
export function pinGroundNow(): Record<string, number> | null {
  const p = S.pin?.get();
  return p && S.pinGround.key.startsWith(groundPlace(p)) ? S.pinGround.values : null;
}

/** A model's own ground at a place: the one it was read over (near-ground.ts) where it publishes no pressure levels, else the real ground averaged over its grid. */
const groundOf = async (m: ModelId, lng: number, lat: number): Promise<number> =>
  (REGISTRY[m].profile ? null : await fetchModelGround(REGISTRY[m].mapModel, lat, lng)) ?? groundNear(lng, lat, REGISTRY[m].gridKm);

export async function loadPinGround() {
  const p = S.pin?.get();
  // Wind and the feels-like read it: the layer on the map, or a strip in the forecast summary window. So do the clouds in the Summary's days and on a trip's page.
  if (!p || (S.active.id !== 'wind' && S.active.id !== 'temperature' && !app.summaryOn())) return;
  const models = [...new Set(S.pinTimeline.segments.map((x) => x.model as ModelId))];
  if (!models.length) return; // the pin's models are not picked yet
  const key = `${groundPlace(p)}${models.join(',')}`;
  if (key === S.pinGround.key) return;
  // The same place with models already read (a new run): nothing to wait for.
  const known = pinGroundNow();
  S.pinGround.key = key;
  if (known && models.every((m) => m in known)) return;
  S.pinGround.values = null;
  const got = await Promise.all(models.map(async (m) => [m, await groundOf(m, p.lng, p.lat).catch(() => null)] as const));
  if (key !== S.pinGround.key) return;
  S.pinGround.values = Object.fromEntries(got.flatMap(([m, g]) => (g === null ? [] : [[m, g] as const])));
  app.renderReadout();
  S.scrubber.refresh();
  app.scheduleDetails();
  app.refreshSummary();
}

/**
 * Fetch the past two days' observed 6-hour totals at the pin (once per place
 * and 6 hours). The last few places are kept, so moving the pin back asks
 * nothing.
 */
let observedFor = '';
let observedAtPlace = '';
const observedKept = new Map<string, NonNullable<typeof S.observed>>();
export async function loadObserved() {
  const p = S.pin?.get();
  if (!p || S.usingSaved) return;
  // A country's analysis is asked only inside that country (globe task 10).
  const from = observedAtPoint(p.lng, p.lat);
  if (!from) { if (S.observed) { S.observed = undefined; observedFor = observedAtPlace = ''; app.scheduleDetails(); app.refreshSummary(); } return; }
  const now = new Date();
  const key = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}|${Math.floor(now.getTime() / 21_600_000)}`;
  if (key === observedFor) return;
  observedFor = key;
  // Another place's rain never stands at the pin: until this place's comes, its past is the model's.
  const at = key.split('|')[0]!;
  const moved = at !== observedAtPlace;
  observedAtPlace = at;
  const kept = observedKept.get(key);
  if (kept) {
    S.observed = kept.length ? kept : undefined;
    S.scrubber.refresh();
    app.scheduleDetails();
    app.refreshSummary();
    return;
  }
  if (moved && S.observed) {
    S.observed = undefined;
    S.scrubber.refresh();
    app.scheduleDetails();
    app.refreshSummary();
  }
  try {
    const got = await from.fetchObserved(p.lat, p.lng, new Date(now.getTime() - PAST_HOURS * 3_600_000), now);
    observedKept.set(key, got);
    if (observedKept.size > 16) observedKept.delete(observedKept.keys().next().value!);
    if (key !== observedFor) return;
    S.observed = got.length ? got : undefined;
    S.scrubber.refresh();
    app.scheduleDetails();
    app.refreshSummary();
  } catch (err) {
    console.warn('no observed precipitation', err);
    // The pin has moved on: its own request is on the way.
    if (key !== observedFor) return;
    observedFor = '';
    // Asked again soon, then less often, and at once when the signal is back
    // (before Nov 28 a drop mid-load left the model's guess in its place until the pin moved).
    clearTimeout(observedRetry.timer);
    const wait = retryDelay(observedRetry.tries++);
    if (wait !== null && navigator.onLine) observedRetry.timer = window.setTimeout(() => void loadObserved(), wait);
    return;
  }
  clearTimeout(observedRetry.timer);
  observedRetry = { timer: 0, tries: 0 };
}
let observedRetry = { timer: 0, tries: 0 };
addEventListener('online', () => {
  if (!observedRetry.tries) return;
  observedRetry.tries = 0;
  void loadObserved();
});
/**
 * The runs a saved area holds, by model, for use without signal: the area
 * the pin is in (else the newest saved), its first model and any later ones.
 */
export function savedRuns(): Partial<Record<ModelId, RunMetadata>> {
  const p = S.pin?.get();
  const inPin = p ? S.savedAreas.filter((a) => areaContains(a, p.lng, p.lat)) : [];
  const a = [...(inPin.length ? inPin : S.savedAreas)].sort((x, y) => y.savedAt.localeCompare(x.savedAt))[0];
  if (!a) return {};
  const out: Partial<Record<ModelId, RunMetadata>> = {};
  for (const part of areaParts(a)) {
    const w = part.weather;
    const spec = modelForMapModel(w.model);
    if (!spec || out[spec.id]) continue;
    const ref = new Date(w.run);
    out[spec.id] = { model: w.model, completed: true, referenceTime: ref, lastModified: new Date(a.savedAt), validTimes: [ref, ...w.validTimes.map((t) => new Date(t))], variables: [] };
  }
  return out;
}

/**
 * The run to show: the map files' newest, unless the point API still serves
 * an older one; then that older run (its map files stay online), so the map
 * and the pin always show the same run.
 */
export async function sharedRun(latest: RunMetadata): Promise<RunMetadata> {
  const api = await Promise.race([
    fetchApiRun(latest.model).catch(() => null),
    new Promise<null>((res) => setTimeout(() => res(null), 4000)),
  ]);
  if (!api || api.getTime() >= latest.referenceTime.getTime()) return latest;
  const shift = latest.referenceTime.getTime() - api.getTime();
  return { ...latest, referenceTime: api, validTimes: latest.validTimes.map((t) => new Date(t.getTime() - shift)) };
}

/**
 * HRDPS's shared run (sharedRun), asked again only when the map files have a
 * newer run, or while the point API still serves an older one than they do.
 */
let sharedRead: RunMetadata | null = null;
async function sharedRunFor(latest: RunMetadata): Promise<RunMetadata> {
  // The point API already serves this run: nothing newer to learn from it.
  if (sharedRead?.referenceTime.getTime() === latest.referenceTime.getTime()) return latest;
  sharedRead = await sharedRun(latest);
  return sharedRead;
}

/**
 * The newest run of each model asked for (by default the ones the screen,
 * the pin and the menu need: Auto by area, task 6), in parallel. HRDPS
 * follows the point API's run (see sharedRun).
 */
export async function fetchAllRuns(ids: ModelId[] = wantedModels()) {
  for (const m of ids) asked.add(m);
  const got = await Promise.all(ids.map(async (m) => {
    const spec = REGISTRY[m];
    try {
      const latest = await latestRun(spec.mapModel);
      const surface = m === 'hrdps' ? await sharedRunFor(latest) : latest;
      const prof = spec.profileMapModel ? await latestRun(spec.profileMapModel).catch(() => null) : null;
      return [m, surface, prof] as const;
    } catch {
      return [m, null, null] as const;
    }
  }));
  const surface: Partial<Record<ModelId, RunMetadata>> = {};
  const profile: Partial<Record<ModelId, RunMetadata>> = {};
  for (const [m, a, b] of got) { if (a) surface[m] = a; if (b) profile[m] = b; }
  return { surface, profile };
}

export const runsKey = (r: Partial<Record<ModelId, RunMetadata>>) => Object.entries(r).map(([k, v]) => `${k}:${v!.referenceTime.toISOString()}`).sort().join('|');

export async function loadRun() {
  // "Saved data only": no network at all while a saved area exists.
  const savedOnly = savedOnlyActive();
  const next = savedOnly ? { surface: {}, profile: {} } : await fetchAllRuns().catch(() => ({ surface: {}, profile: {} }));
  if (Object.keys(next.surface).length) {
    // Runs of models no longer wanted stay (the screen may come back to them); new ones join.
    const surface = S.usingSaved ? next.surface : { ...S.runs, ...next.surface };
    const profile = S.usingSaved ? next.profile : { ...S.profileRuns, ...next.profile };
    const changed = S.usingSaved || runsKey(surface) !== runsKey(S.runs) || runsKey(profile) !== runsKey(S.profileRuns);
    S.usingSaved = false;
    S.runs = surface;
    S.profileRuns = profile;
    if (changed) {
      rebuildTimeline();
      void app.updateFills();
      void loadSeries();
      void app.loadSummarySeries();
    }
    runsCame();
    app.renderRunAge();
    document.body.dataset.run = 'ready';
    return;
  }
  // No signal (or saved data only): a saved area's runs.
  const savedSet = savedRuns();
  const saved = savedSet.hrdps ?? Object.values(savedSet)[0];
  if (saved) {
    const changed = !S.usingSaved || runsKey(savedSet) !== runsKey(S.runs);
    S.runs = savedSet;
    S.profileRuns = {};
    S.usingSaved = true;
    if (changed) {
      rebuildTimeline();
      void app.updateFills();
      void loadSeries();
      void app.loadSummarySeries();
    }
    app.renderRunAge();
    document.body.dataset.run = 'saved';
    return;
  }
  document.body.dataset.run = 'error';
  retryRuns();
  if (S.active.frames || S.active.mapOnly) { app.renderRunAge(); return; }
  $('run-age').textContent = 'Weather unavailable · tap to retry';
  S.scrubber.setStatus(navigator.onLine ? 'Could not reach the weather data' : 'No signal · the weather will load when it is back');
}

/**
 * No run reached and nothing saved: asked again soon, then less often, and
 * not at all after six tries (core/time/retry.ts); at once when the signal
 * comes back, or on a tap. Before Nov 28 the app stayed on "Weather
 * unavailable" until tapped, or for up to 10 minutes.
 */
let runsRetry = { timer: 0, tries: 0 };
function retryRuns(): void {
  clearTimeout(runsRetry.timer);
  const wait = retryDelay(runsRetry.tries++);
  if (wait !== null && navigator.onLine) runsRetry.timer = window.setTimeout(() => void loadRun(), wait);
}
function runsCame(): void {
  clearTimeout(runsRetry.timer);
  runsRetry = { timer: 0, tries: 0 };
}
/** Why the service gives nothing: a short refusal, or its hourly or daily limit spent, with when it answers again. */
export const busyWords = (): string => S.profiles.apiLongDown
  ? `forecast service’s free limit is used up · back ${formatWhen(new Date(S.profiles.apiRetryAt), new Date(clockNow()))}`
  : 'forecast service is busy · trying again shortly';
export let seriesSeq = 0;
/**
 * Asking again for parts of the pin's series that did not come (service busy,
 * connection dropped): soon at first, then less often, and after six tries
 * (about 3 minutes) not at all (core/time/retry.ts). `stopped` then says so
 * on screen until something changes: another place, layer or run starts
 * afresh, and so do the app coming back to the screen and the connection
 * coming back.
 */
export let seriesRetry = { timer: 0, key: '', tries: 0, stopped: false };
/** Shown while the pin's forecast is no longer asked for. */
export const STOPPED_STATUS = 'The forecast service is not answering · move the pin to try again';
export function retrySeries(key: string): boolean {
  if (seriesRetry.key !== key) seriesRetry = { timer: 0, key, tries: 0, stopped: false };
  clearTimeout(seriesRetry.timer);
  const backoff = retryDelay(seriesRetry.tries++);
  if (backoff === null) { seriesRetry.stopped = true; return false; }
  // When the service gave a time, then.
  const delay = Math.max(backoff, S.profiles.apiRetryAt - clockNow() + 500);
  // Timed for ?perf (task 17): the wait before the pin's forecast is asked again.
  const t0 = stopwatch.start();
  seriesRetry.timer = window.setTimeout(() => { stopwatch.stop('Pin forecast: waiting to ask again', t0, 'wait'); void loadSeries(); }, delay);
  return true;
}
/** After the tries ran out: start again (the app is back on screen, or the connection is). */
function resumeSeries() {
  if (!seriesRetry.stopped) return;
  seriesRetry = { timer: 0, key: '', tries: 0, stopped: false };
  void loadSeries();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeSeries(); });
/**
 * The signal is back: what did not come is asked for now, not at the next
 * try (which can be a minute or more away): the runs when none was reached
 * (or the app fell back on a saved area), and the pin's forecast.
 */
addEventListener('online', () => {
  S.profiles.connectionBack();
  if (document.body.dataset.run === 'error' || (S.usingSaved && !savedOnlyActive())) { runsRetry.tries = 0; void loadRun(); return; }
  if (seriesRetry.key) {
    clearTimeout(seriesRetry.timer);
    seriesRetry = { timer: 0, key: '', tries: 0, stopped: false };
    void loadSeries();
  }
});

/** One model's part of the pin's series, for the active layer. */
export async function modelSeries(layer: LayerSlots, m: ModelId, first: boolean, lat: number, lng: number, onPartial?: (s: PointSeries) => void, onLater?: (s: PointSeries) => void): Promise<PointSeries> {
  const spec = REGISTRY[m];
  const r = (usesProfile(layer) ? S.profileRuns[m] : undefined) ?? S.runs[m]!;
  const amounts = layer.pinNeeds.some(isAmount);
  const past = first && !S.usingSaved ? PAST_HOURS : 0;
  const extra = pinExtra();
  if (m === 'hrdps' && !S.usingSaved) {
    // One request for every layer: profile, wind, surface values and the
    // amounts, past hours included. Its amounts are the map files' own
    // numbers (the same model cell; checked hour by hour Nov 17), so the map,
    // the pin and saved areas still agree.
    try {
      return await S.profiles.pinSeries(r, lat, lng, onPartial, { amounts: true, pastHours: past, extra });
    } catch (err) {
      console.warn('point API unavailable for the pin; reading the map files', err);
    }
  }
  // Hour by hour from the map files (minutes, thousands of downloads) only when the service is out for long (its hourly
  // or daily limit), and only what this layer shows: every layer's wind by height was a third of it (Jan 1, 2027).
  const fromFiles = (onPart?: (s: PointSeries) => void) => S.profiles.nearSeries(r, lat, lng, Infinity, layer.pinNeeds.filter((v) => !isAmount(v)), onPart);
  if (m === 'hrdps' && amounts) {
    // Without the point API (or offline): amounts from the map files or the
    // saved area. The profile joins from the files hour by hour (minutes,
    // thousands of reads) only when the service is out for long (its hourly
    // or daily limit); a brief refusal waits for the service (the series asks again).
    // Before Nov 28 it always read the files: about 6,000 pieces a pin.
    const own = (S.usingSaved ? await savedSeries(r, lat, lng) : null) ?? (S.usingSaved ? null : await fetchPointSeries(r, precip.needs, lat, lng));
    if (!own) throw new Error('the pin is outside the saved areas');
    const profP = (!S.usingSaved && S.profiles.apiLongDown ? fromFiles() : S.profiles.pinSeries(r, lat, lng, undefined, { amounts: past > 0, pastHours: past, extra })).catch((err) => { console.warn('no profile for the pin', err); return null; });
    const quick = await Promise.race([profP, new Promise<null>((res) => setTimeout(() => res(null), 5000))]);
    if (quick) return overlay(quick, own);
    void profP.then((prof) => { if (prof) onLater?.(overlay(prof, own)); });
    // Only the quick part (no profile, no past hours): shown, but not kept as
    // whole; the series asks the service again (before Nov 28 it was kept until
    // the next run, after a dropped connection too).
    if (!S.usingSaved) partialSeries.add(own);
    return own;
  }
  if (m === 'hrdps' && !S.usingSaved && S.profiles.apiLongDown) {
    const own = await fromFiles(onPartial);
    // Without the past hours: asked of the service once it answers again.
    partialSeries.add(own);
    return own;
  }
  if (m === 'hrdps') return S.profiles.pinSeries(r, lat, lng, onPartial, { amounts, profile: spec.profile, pastHours: past, extra });
  // Longer models: the point API gives every hour in one request. Without it,
  // precipitation reads its amounts from the model's map files (the profile,
  // hour by hour over days, would be too slow; rain or snow then uses the
  // model's own split).
  try {
    // Never days of map files hour by hour (that takes many minutes): without
    // the service, profiles wait for it (the series asks again); amounts read
    // their own files only when the service is out for long, like the profile.
    return await S.profiles.pinSeries(r, lat, lng, onPartial, { amounts, profile: spec.profile, pastHours: past, extra });
  } catch (err) {
    if (S.usingSaved || err instanceof OutsideModelError || !S.profiles.apiLongDown) throw err;
    if (amounts) {
      const own = await fetchPointSeries(S.runs[m]!, precip.needs, lat, lng);
      if (!first || !spec.profile) return own;
      // Its temperatures by height for the next two days, from the map files too: without them what
      // falls at each height is not known, and the snow line has no height (Kaden, Dec 31 2026: the
      // graphs by height worked with HRDPS alone). They take a while, so the amounts
      // show first and the hours fill in as they come, those nearest now first.
      partialSeries.add(own);
      const join = (prof: PointSeries) => { const whole = joinProfile(own, prof); partialSeries.add(whole); return whole; };
      const profP = S.profiles.nearSeries(S.profileRuns[m] ?? r, lat, lng, NEAR_HOURS, [], (part) => onLater?.(join(part))).catch((e) => { console.warn('no profile for the pin', e); return null; });
      const quick = await Promise.race([profP, new Promise<null>((res) => setTimeout(() => res(null), 200))]);
      if (quick) return join(quick);
      void profP.then((prof) => { if (prof) onLater?.(join(prof)); });
      return own;
    }
    // Outside HRDPS the pin's first model reaches days ahead: its next two
    // days come from the map files, so a new place still has a forecast on a
    // day the service's limit is spent (Kaden, Dec 22: Kyrgyzstan said "busy").
    // The later days are asked of the service once it answers again.
    if (!first || !spec.profile) throw err;
    // Only what this layer shows (each variable is a read per step), not every layer's.
    const near = await S.profiles.nearSeries(r, lat, lng, NEAR_HOURS, layer.pinNeeds.filter((v) => !isAmount(v)), onPartial);
    partialSeries.add(near);
    return near;
  }
}

/** Hours of the pin's forecast read from the map files for a model that reaches days ahead. */
const NEAR_HOURS = 48;

/** A model's part of the pin's series that holds only the map files' amounts while the service did not answer. */
const partialSeries = new WeakSet<PointSeries>();
/** Whether a model's part came with all that was asked for. */
export const cameWhole = (s: PointSeries | null): boolean => !!s && !partialSeries.has(s);

/** `base` with `top`'s values wherever `top` has that time (same place). */
export function overlay(base: PointSeries, top: PointSeries): PointSeries {
  const at = new Map(top.times.map((t, i) => [t.getTime(), i]));
  const values: PointSeries['values'] = { ...base.values };
  for (const [k, v] of Object.entries(top.values) as [keyof PointSeries['values'], number[]][]) {
    const old = base.values[k];
    values[k] = base.times.map((t, i) => { const j = at.get(t.getTime()); return j === undefined ? old?.[i] ?? NaN : v[j]!; });
  }
  return { ...base, values };
}

/**
 * The pin's series along the time line: the past hours (earlier runs), then
 * each model's hours up to its last step, hourly, so totals never skip
 * hours. Each stretch names its model and run.
 */
export const stitch = (parts: (PointSeries | null)[]): PointSeries | null => stopwatch.time('Pin forecast: join the models', () => stitchUntimed(parts));
function stitchUntimed(parts: (PointSeries | null)[]): PointSeries | null {
  const firstPart = parts[0];
  const tl = S.pinTimeline;
  if (!firstPart || !tl.segments.length) return firstPart ?? null;
  const times: Date[] = [];
  const pick: { part: PointSeries; i: number }[] = [];
  const segments: NonNullable<PointSeries['segments']> = [];
  let prev = -Infinity;
  tl.segments.forEach((seg, k) => {
    const part = parts[k];
    if (!part) return;
    const end = seg.steps[seg.steps.length - 1]!.getTime();
    const start = k === 0 ? -Infinity : prev;
    const from = times.length;
    part.times.forEach((t, i) => {
      const x = t.getTime();
      if (x > start && x <= end) { times.push(t); pick.push({ part, i }); }
    });
    if (times.length > from) {
      const firstStep = seg.steps[0]!.getTime();
      const pastEnd = times.findIndex((t) => t.getTime() >= firstStep);
      if (k === 0 && pastEnd > 0) segments.push({ model: seg.model, run: seg.run, from: times[0]!, to: times[pastEnd - 1]!, kind: 'earlier' });
      segments.push({ model: seg.model, run: seg.run, from: times[k === 0 ? Math.max(0, pastEnd) : from]!, to: times[times.length - 1]!, kind: 'forecast' });
    }
    prev = end;
  });
  const keys = new Set<keyof PointSeries['values']>();
  for (const p of parts) if (p) for (const k of Object.keys(p.values) as (keyof PointSeries['values'])[]) keys.add(k);
  const values: PointSeries['values'] = {};
  for (const k of keys) values[k] = pick.map(({ part, i }) => part.values[k]?.[i] ?? NaN);
  return { ...firstPart, times, values, segments };
}

/** The layer, models and runs the series on screen was read for: another place's may stand in only for the same ones. */
let seriesUnder = '';
/** Whether a series was read within one model cell of a place. */
const besides = (s: PointSeries, lat: number, lng: number): boolean => distanceKm(s, { lat, lon: lng }) < (s.label.gridKm || 0);
/**
 * The pin went somewhere else. Its last place's forecast stays only within one
 * model cell, read at the new spot's own height, until the new spot's own
 * comes: farther away it is not this place's weather, so the wheel shows
 * (Kaden, Dec 21: the old value showed at the new spot, then the wheel, then a value).
 */
export function leaveSeries(lat: number, lng: number): void {
  ++seriesSeq;
  if (S.series && !besides(S.series, lat, lng)) S.series = null;
}

export async function loadSeries() {
  // Radar has no forecast at the pin, air quality reads its own, and the Map layer has no weather: drop any series still on its way.
  // The Summary reads its own series for every layer it shows (app/summary/wiring.ts).
  if (S.active.frames || S.active.ownHours || S.active.mapOnly || S.active.combines) { ++seriesSeq; S.scrubber.setStatus(''); if (S.active.combines || S.active.ownCard) void app.loadSummarySeries(); return; }
  const p = S.pin.get();
  if (!p) return;
  // The pin's models follow it (task 6): runs not read yet are asked for first (loadRun comes back here).
  if (needsRuns()) { void loadRun().then(() => { if (!needsRuns()) void loadSeries(); }); return; }
  if (!pinTimelineNow().segments.length) return;
  // A model picked by hand that does not reach the pin: nothing is asked (the service would refuse it); the readout says "Outside HRDPS" (Dec 5).
  const outside = handOutside(S.active, p.lng, p.lat);
  if (outside) {
    ++seriesSeq;
    S.series = null;
    S.scrubber.setStatus(`The pin is outside ${REGISTRY[outside].label}’s area (${areaOfModel(outside).name})`);
    app.renderReadout();
    S.scrubber.refresh();
    document.body.dataset.series = 'outside';
    return;
  }
  void loadObserved();
  void loadPinGround();
  void loadPinSky();
  const layer = S.active;
  const tlKey = S.pinTimeline.segments.map((x) => `${x.model}@${x.run.toISOString()}`).join(',');
  const key = `${layer.id}|${tlKey}|${p.lat.toFixed(4)},${p.lng.toFixed(4)}|${S.usingSaved}`;
  const under = `${layer.id}|${tlKey}|${S.usingSaved}`;
  const cached = S.store.get(key);
  const mine = ++seriesSeq;
  if (cached) {
    S.series = cached;
    seriesUnder = under;
    document.body.dataset.seriesComplete = 'true';
  } else {
    document.body.dataset.seriesComplete = 'false';
    // Asking again for missing stretches: keep showing what is there meanwhile.
    const again = seriesRetry.key === key && !!S.series;
    // The place next door's, for the moment the request takes; gone if it fails.
    let standIn = !again && !!S.series && seriesUnder === under && besides(S.series, p.lat, p.lng);
    if (!again) {
      if (!standIn) S.series = null;
      S.scrubber.setStatus('Loading the pin’s forecast…');
      app.renderReadout();
    }
    const segs = S.pinTimeline.segments;
    const parts: (PointSeries | null)[] = segs.map(() => null);
    // The first model first, so the readout comes quickly; the rest join it.
    try {
      const update = (part: PointSeries) => {
        if (mine !== seriesSeq) return;
        parts[0] = part;
        standIn = false;
        S.series = stitch(parts);
        seriesUnder = under;
        app.renderReadout();
        S.scrubber.refresh();
      };
      // Timed for ?perf (task 17): the first model's series, which the readout and "ready" wait for.
      parts[0] = await stopwatch.wait('Pin forecast: first model', modelSeries(layer, segs[0]!.model as ModelId, true, p.lat, p.lng, update, update));
    } catch (err) {
      if (mine !== seriesSeq) return;
      console.error(err);
      if (standIn) { S.series = null; app.renderReadout(); S.scrubber.refresh(); }
      if (S.usingSaved) { S.scrubber.setStatus('The pin is outside the saved area'); return; }
      // The model does not reach the pin (the service said so): never asked again, never "busy".
      if (err instanceof OutsideModelError) { S.scrubber.setStatus(`The pin is outside ${REGISTRY[segs[0]!.model as ModelId]?.label ?? segs[0]!.model}’s area`); app.renderReadout(); return; }
      // No signal: said as such (not "busy"), and asked for again once it is back.
      if (!navigator.onLine) { retrySeries(key); S.scrubber.setStatus('No signal · the pin’s forecast will load when it is back'); app.renderReadout(); return; }
      if (retrySeries(key)) { S.scrubber.setStatus(`The ${busyWords()}`); return; }
      S.scrubber.setStatus(STOPPED_STATUS);
      app.renderReadout();
      return;
    }
    if (mine !== seriesSeq) return;
    S.series = stitch(parts);
    seriesUnder = under;
    S.scrubber.setStatus('');
    app.renderReadout();
    S.scrubber.refresh();
    document.body.dataset.series = 'ready';
    await Promise.all(segs.slice(1).map(async (seg, k) => {
      parts[k + 1] = await modelSeries(layer, seg.model as ModelId, false, p.lat, p.lng).catch((err) => { console.warn(`no ${seg.model} series for the pin`, err); return null; });
    }));
    if (mine !== seriesSeq) return;
    S.series = stitch(parts);
    // Kept only when whole: a stretch that did not come is asked for again
    // (parts already read come from memory), never remembered as missing.
    const whole = parts.every(cameWhole);
    document.body.dataset.seriesComplete = String(whole);
    if (whole) { if (S.series) S.store.put(key, S.series); clearTimeout(seriesRetry.timer); seriesRetry = { timer: 0, key: '', tries: 0, stopped: false }; }
    else if (!S.usingSaved) retrySeries(key);
  }
  S.scrubber.setStatus('');
  app.renderReadout();
  S.scrubber.refresh();
  document.body.dataset.series = 'ready';
}

/** The pin's series from a saved area's grids (same run), for use without signal. */
export async function savedSeries(r: RunMetadata, lat: number, lng: number): Promise<PointSeries | null> {
  for (const a of S.savedParts) {
    if (!areaContains(a, lng, lat) || new Date(a.weather.run).getTime() !== r.referenceTime.getTime()) continue;
    if (!precip.needs.every((v) => a.weather.files[v])) continue;
    const w = await loadSavedWeather(a).catch(() => null);
    if (!w) continue;
    // The nearest model cell, as online (and as Open-Meteo's point forecast).
    const values = Object.fromEntries(precip.needs.map((v) => [v, w.times.map((_, i) => sampleNative(savedStep(w, i), v, lat, lng))]));
    return {
      label: { source: a.weather.source, model: a.weather.model, run: new Date(a.weather.run), gridKm: MODELS[a.weather.model]?.gridKm ?? NaN, licence: '', attribution: '', fetchedAt: new Date(a.savedAt), offline: true },
      lat, lon: lng, times: w.times, stepHours: a.weather.stepHours, values,
    };
  }
  return null;
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const rebuildTimeline = stopwatch.timed('Time line: rebuild', rebuildTimelineUntimed);
