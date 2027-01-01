// The weather on the map (Weather section): the precipitation, temperature and
// wind fills drawn by the app's own GPU renderer, the 0 °C or
// snow line, and what the map holds for the details' In view line. Grid
// fields come from memory, then a saved area, then the network. Moved out of
// app/main.ts; it reads the shared state in app/state.ts.
import { clockNow } from '../data/api-cache';
import { onScreen, placesUnder } from '../map/on-screen';
import type { GeoJSONSource } from 'maplibre-gl';
import { S, app } from '../state';
import type { ViewSample } from '../../layers/contract';
import { PROFILE_LEVELS, PROFILE_RH_VARIABLES, type GridField } from '../../core/vocabulary';
import { MemoryStore } from '../../core/store/memory-store';
import { MAP_LAT, gridRequests, type GridRequest } from '../../core/geo/grid-request';
import { areaOverlaps, type SavedArea } from '../../core/offline/saved-area';
import { latticeAxis, freezingLevel } from '../../core/temperature/toposcale';
import { dewPoint } from '../../core/temperature/feels-like';
import { MODELS as REGISTRY, type ModelId } from '../../adapters/openmeteo-maps/models';
import { MODELS } from '../../adapters/openmeteo-maps/point-series';
import { fetchGridField } from '../../adapters/openmeteo-maps/grid-field';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import * as precip from '../../layers/precipitation';
import { precipitation } from '../../layers/precipitation';
import { temperature, temperatureRenderStyle } from '../../layers/temperature';
import { wind, windRenderStyle } from '../../layers/wind';
import { airQuality } from '../../layers/air-quality';
import { sun } from '../../layers/sun';
import { TypedRateLayer } from '../../render/grid-gl/typed-rate-layer';
import { TerrainTemperatureLayer } from '../../render/grid-gl/terrain-temperature-layer';
import { TerrainWindLayer } from '../../render/grid-gl/terrain-wind-layer';
import { ModelGroundLayer, type GroundField } from '../../render/grid-gl/model-ground-layer';
import { fetchSurfaceField, type SurfaceVariable } from '../../adapters/openmeteo-maps/surface-field';
import { gustAt, type WindProfile } from '../../core/wind/wind';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import { MODEL_SPACING_DEG, SURFACE_VARIABLES, type NodeData } from '../data/profile-source';
import { mapTime, nodeNeeds, runAt, runsPending, busyWords } from '../data/forecast';
import { nearestStep } from '../../core/sources/plan';
import { retryDelay } from '../../core/time/retry';
import { loadSavedWeather, savedStep } from '../offline/saved-areas';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import { groundLines, levelLine, packLineGrid, type GroundPiece, type LineFeatures, type CellPack, type LineKind, type LineResult } from '../map/freezing-line';
import { linesFor } from './lines';
import { readAhead, stepsAhead, stopReadingAhead } from './read-ahead';
import { steadyLinesFor } from './steady-lines';
import { meanGround } from '../../core/temperature/ground-profile';
import { features } from '../shell/feature-switches';
import { groundLater } from './model-ground';
import { mercatorWind, modelGround, nodeProfiles, packWind, screenWind, windComplete, type MercatorWind } from '../map/wind-field';
import { colorToken, type Theme } from '../theme/tokens';
import { mapTheme } from '../map/map-theme';
import { hideRadar, showRadarFrame } from '../radar/frames';
import { maskAt, nodePlan, regionBoxes, type NodeAsk, type SourceMask } from '../../core/sources/plan';
import { areaOf, setShownPlan, sideLabel, viewPlan, type PlanSource, type ViewPlan } from './source-plan';
import { addBorderLayers, clearBorder, recolourBorder, setBorder } from '../map/source-border';
import { stopwatch } from '../../core/perf/stopwatch';
import { wavesInLook } from '../map/map-settings';

// The map fill: the app's own renderer, fed grid fields for the view and
// the cursor's step. Fields come from the store first, then the adapter.
export let precipLayer: TypedRateLayer;
export let tempLayer: TerrainTemperatureLayer;
export let windLayer: TerrainWindLayer;
/** Temperature and wind on the model's own ground, zoomed out (GROUND_BELOW). */
export let tempGroundLayer: ModelGroundLayer;
export let windGroundLayer: ModelGroundLayer;

/**
 * Below this zoom (the globe zoomed out past where the old flat map stopped:
 * continents and the whole ball), temperature and wind are the model's own
 * 2 m temperature and 10 m wind from the map files, and the rain/snow split
 * and the lines follow its 2 m values (Kaden, Dec 4, globe task 8: Weather
 * rule 2). The node profiles over the terrain would be thousands of
 * kilometres apart there. Zoom 4 and closer: terrain-corrected, as before.
 * With saved data only, the saved area's profiles are used at any zoom.
 */
export const GROUND_BELOW = 4;
/** The next hours are read ahead from this zoom in (a mountain range or closer): further out an hour is several times the size. */
const AHEAD_FROM = 7;
export const zoomedOut = (): boolean => !S.usingSaved && S.map.getZoom() < GROUND_BELOW;

/** Creates the fills once the map exists, and follows the map's moves. */
export function setupFills(): void {
precipLayer = new TypedRateLayer('precip-grid', precip.precipRenderStyle(app.settingsFor(precipitation).type as 'all' | 'rain' | 'snow'));
tempLayer = new TerrainTemperatureLayer('temperature-grid', temperatureRenderStyle(), PROFILE_LEVELS.length);
windLayer = new TerrainWindLayer('wind-grid', windRenderStyle(), PROFILE_LEVELS.length);
tempGroundLayer = new ModelGroundLayer('temperature-ground', temperatureRenderStyle(), 'temperature');
windGroundLayer = new ModelGroundLayer('wind-ground', windRenderStyle(), 'wind');
watchMoves();
}
export let mosaic: Mosaic | null = null;

/**
 * What the map's colours were last worked out from, kept to read the same
 * weather at one place and height (app/weather/at-place.ts): each model's
 * numbers with its part of the screen. Null while the map shows none, or shows
 * the model's own coarse ground (zoomed out).
 */
export type Drawn = { plan: ViewPlan } & (
  | { layer: 'temperature'; feels: { mosaic: Mosaic; ground: Float32Array } | null; parts: { id: ModelId; grid: NodeData; profilesAt?: WindProfile[] | undefined }[] }
  | { layer: 'wind'; mosaic: Mosaic; ground: Float32Array; parts: { id: ModelId; grid: NodeData; profilesAt: WindProfile[] }[] }
  | { layer: 'precipitation'; share: LineResult['share']; grids: { id: ModelId; grid: NodeData }[]; parts: { id: ModelId; field: GridField; shift: number }[] });
let drawn: Drawn | null = null;
export const drawnWeather = (): Drawn | null => drawn;
const drawnListeners = new Set<() => void>();
/** Told each time the map's weather changes, or goes. */
export function onDrawnWeather(fn: () => void): void { drawnListeners.add(fn); }
function setDrawn(next: Drawn | null): void {
  if (next === drawn) return;
  drawn = next;
  for (const fn of drawnListeners) fn();
}
/** The mosaic the temperature fill draws its terrain from (set with the profiles it goes with). */
let shownElevation: Mosaic | null = null, shownGround: string | null = null;
/** `ground`: the model's ground under it, for the feels-like's wind. */
function showElevation(m: Mosaic, ground: { key: string; data: Float32Array } | null = null): void {
  if (m === shownElevation && (ground?.key ?? null) === shownGround) return;
  shownElevation = m;
  shownGround = ground?.key ?? null;
  tempLayer.setElevation(m, ground);
}
/** How far beyond each screen edge the temperature fill reaches, as a share of the screen. */
export const PAN_MARGIN = 0.35;
export const fieldStore = new MemoryStore<GridField>(48);
export let fillTimer = 0;
export let fillSeq = 0;

export function fieldKey(r: RunMetadata, t: Date, gridKey: string) {
  return `${r.model}|${r.referenceTime.toISOString()}|${t.toISOString()}|${gridKey}`;
}

type Box = [number, number, number, number];
export const covers = (a: Box, b: Box) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];

/** A saved area's field for this run and step, if it has one (and covers `need`, when given). */
export async function savedField(r: RunMetadata, t: Date, need: Box | null, overlap: Box): Promise<{ field: GridField; key: string } | null> {
  for (const a of S.savedParts) {
    if (a.weather.model !== r.model || new Date(a.weather.run).getTime() !== r.referenceTime.getTime()) continue;
    if (need ? !covers(a.bbox, need) : !areaOverlaps(a, overlap)) continue;
    if (!precip.needs.every((v) => a.weather.files[v])) continue; // saved without precipitation
    const w = await loadSavedWeather(a).catch(() => null);
    if (!w) continue;
    const i = w.times.findIndex((x) => x.getTime() === t.getTime());
    if (i < 0) continue;
    // Resampled from the saved model cells exactly as live fields are.
    const box = savedStep(w, i);
    // Fitted in a worker (Performance fix 14); the saved arrays are kept, so they are copied, not handed over.
    const values = await regridAsync(box, precip.needs, a.bbox, a.weather.nx, a.weather.ny);
    const field: GridField = {
      label: { source: a.weather.source, model: a.weather.model, run: new Date(a.weather.run), gridKm: MODELS[a.weather.model]?.gridKm ?? NaN, licence: '', attribution: '', fetchedAt: new Date(a.savedAt), offline: true },
      validTime: t, stepHours: a.weather.stepHours, bbox: a.bbox, nx: a.weather.nx, ny: a.weather.ny, values,
    };
    return { field, key: `saved:${a.id}` };
  }
  return null;
}

/** The one read path: memory, then a saved area that covers the view, then the network, then any saved area in view. */
export async function getField(r: RunMetadata, t: Date, req: GridRequest): Promise<{ field: GridField; key: string }> {
  const key = fieldKey(r, t, req.key);
  const hit = fieldStore.get(key);
  if (hit) return { field: hit, key: req.key };
  const saved = await savedField(r, t, req.bbox, req.bbox);
  if (saved) return saved;
  // Saved data only (no signal, or the switch): never wait on the network.
  if (S.usingSaved) {
    const partial = await savedField(r, t, null, req.bbox);
    if (partial) return partial;
    throw new Error('not saved for this view');
  }
  try {
    const f = await fetchGridField(r, t, precip.needs, req);
    fieldStore.put(key, f);
    return { field: f, key: req.key };
  } catch (err) {
    const partial = await savedField(r, t, null, req.bbox);
    if (partial) return partial;
    throw err;
  }
}

/** The lattice of profile nodes over a box (every model on screen shares it). */
const latticeFor = (view: Box) => ({ lats: latticeAxis(view[1], view[3], MODEL_SPACING_DEG.cmc_gem_hrdps!), lons: latticeAxis(view[0], view[2], MODEL_SPACING_DEG.cmc_gem_hrdps!) });

/** Which nodes each model is asked for, worked out once per mask and lattice. */
const nodeAsks = new WeakMap<SourceMask, { key: string; asks: Map<string, NodeAsk[]> }>();
function asksFor(plan: ViewPlan, lattice: { lons: number[]; lats: number[] }): Map<string, NodeAsk[]> {
  const key = `${lattice.lons.join()}|${lattice.lats.join()}`;
  const hit = nodeAsks.get(plan.mask);
  if (hit?.key === key) return hit.asks;
  const asks = nodePlan(lattice, plan.mask, areaOf);
  nodeAsks.set(plan.mask, { key, asks });
  return asks;
}

/**
 * Each model's node profiles for the plan, at its own step (Dec 5, model
 * borders): one request per model, only for the nodes its part of the screen
 * blends between, each asked inside its area. Null for a model that has none.
 */
async function planGrids(plan: ViewPlan, lattice: { lons: number[]; lats: number[] }, extra: readonly import('../../core/vocabulary').VariableName[], cachedOnly: boolean): Promise<(NodeData | null)[]> {
  const asks = asksFor(plan, lattice);
  return Promise.all(plan.sources.map((src) => {
    const mine = asks.get(src.id);
    if (!mine?.length) return Promise.resolve(null);
    return S.profiles.nodeGrid(src.run, lattice, src.step, extra, { cachedOnly, asks: mine }).catch((err) => { console.error(err); return null; });
  }));
}

/** Each model's next step ahead of time (instant when the point API answered). */
function nodesAhead(plan: ViewPlan, lattice: { lons: number[]; lats: number[] }, extra: readonly import('../../core/vocabulary').VariableName[]): void {
  const i = S.cursor.allSteps.findIndex((s) => s.getTime() === plan.when.getTime());
  const next = S.cursor.allSteps[i + 1];
  if (!next) return;
  const asks = asksFor(plan, lattice);
  for (const src of plan.sources) {
    const step = nearestStep(src.run.validTimes, next);
    const mine = asks.get(src.id);
    if (step && mine?.length && step.getTime() !== src.step.getTime()) void S.profiles.nodeGrid(src.run, lattice, step, extra, { asks: mine, ahead: true }).catch(() => undefined);
  }
}

/**
 * The layer menu opened: ask for what the other layers read from the height
 * profile (temperature, wind) in this view, so the download is under way, or
 * done, when one is picked. What the map already holds is not asked for again.
 */
export function warmLayers(): void {
  const view = S.mapReady && S.cursor.time && !S.usingSaved && !zoomedOut() ? marginView() : null;
  if (!view) return;
  const when = mapTime(S.cursor.time!);
  if (!runAt(when) || runsPending()) return;
  for (const l of S.layers.filter((x) => x.profile && x !== S.active)) {
    const plan = viewPlan(l, when, view, true);
    if (plan.sources.length && !plainModel(plan)) void planGrids(plan, latticeFor(view), nodeNeeds(l, app.settingsFor(l).map === 'feels'), false);
  }
}

/** The plan's border on the map, and the plan for the top bar and the details. */
function showPlan(plan: ViewPlan | null): void {
  setShownPlan(plan);
  if (!plan || !plan.pieces.length) clearBorder(S.map);
  else setBorder(S.map, plan.pieces, (id, other) => sideLabel(plan, id, other, S.active));
  document.body.dataset.mapSources = plan ? plan.sources.map((x) => x.id).join(',') : '';
  app.renderRunAge();
}

/** A model without height data (ECMWF IFS, picked by hand) stands for temperature or wind as its plain 2 m / 10 m values. */
const plainModel = (plan: ViewPlan) => plan.sources.length > 0 && plan.sources.every((x) => !REGISTRY[x.id].profile);

/** The temperature fill: profiles at a lattice of nodes, terrain per pixel on the GPU, each model in its own part of the screen. */
export async function updateTemperature(when: Date, mine: number, cachedOnly = false) {
  const view = marginView();
  if (!view) { tempLayer.setProfiles(null); showPlan(null); return; }
  const plan = viewPlan(temperature, when, view, !zoomedOut());
  if (zoomedOut() || plainModel(plan)) { setDrawn(null); await temperatureOut(when, view, mine, cachedOnly); return; }
  tempGroundLayer.setFields([]);
  showPlan(plan);
  if (!plan.sources.length) { tempLayer.setProfiles(null); setLine(null); return; }
  const lattice = latticeFor(view);
  const set = app.settingsFor(temperature);
  const feels = set.map === 'feels';
  // Feels-like on the map needs each node's wind by height, 2 m air and humidity (dew point).
  const extra = nodeNeeds(temperature, feels);
  const [m, asked] = await Promise.all([elevationMosaic(view, S.map.getZoom(), mosaic), planGrids(plan, lattice, extra, cachedOnly)]);
  // An area saved without the wind by height (before Dec 30, 2026): the model's 10 m wind.
  const plainer = feels && S.usingSaved && asked.some((g) => !g) ? await planGrids(plan, lattice, [...nodeNeeds(temperature, false), ...SURFACE_VARIABLES], cachedOnly) : null;
  const grids = asked.map((g, k) => g ?? plainer?.[k] ?? null);
  if (mine !== fillSeq || S.active.id !== 'temperature') return;
  // Mid-drag with nothing in memory: keep the picture; the release fetches.
  if (cachedOnly && grids.some((g) => !g)) return;
  mosaic = m;
  const got = plan.sources.map((src, k) => ({ src, grid: grids[k]! })).filter((x) => !!x.grid);
  if (!got.length) {
    showElevation(m);
    tempLayer.setProfiles(null);
    setLine(null);
    unavailable('Temperature');
    return;
  }
  // The lines and In view's temperatures, worked out in a worker (Performance fix 2); the fill changes with them, as before.
  const lines = await planLines(got, plan, m);
  if (lines === undefined || mine !== fillSeq || S.active.id !== 'temperature') return;
  const ground = feels ? groundFor(m, plan, got) : null;
  const parts = got.map(({ src, grid }) => ({ src, grid, profilesAt: feels ? feelsWind(grid) : undefined }));
  showElevation(m, ground);
  tempLayer.feels = feels;
  tempLayer.setParts(parts.map(({ src, grid, profilesAt }) => ({ key: src.id, index: src.index, lattice: packLattice(grid, profilesAt) })), plan.single ? null : plan.mask);
  applyLines(lines, lines ? freezingRange(got.map((x) => x.grid)) : undefined);
  setDrawn({ layer: 'temperature', plan, feels: ground && { mosaic: m, ground: ground.data }, parts: parts.map(({ src, grid, profilesAt }) => ({ id: src.id, grid, profilesAt })) });
  fillCame(plan.sources[0]!.run);
  if (got.length < plan.sources.length) { console.warn('temperature: no nodes from', plan.sources.filter((_, k) => !grids[k]).map((x) => x.id).join(', ')); unavailable('Temperature'); }
  document.body.dataset.fill = 'ready';
  nodesAhead(plan, lattice, extra);
}

/** Nothing for the view because the forecast service said no for now: say so, and ask again when it may be asked. */
export let apiRetryTimer = 0;
export function unavailable(what: string) {
  const at = S.profiles.apiRetryAt;
  // No signal: asked again when it is back (fillFailed).
  if (!S.usingSaved && !navigator.onLine) { fillFailed(what); return; }
  if (S.usingSaved) { S.scrubber.setStatus(`${what} is not saved for this area`); return; }
  // A piece refused or timed out with no time to ask again: asked again by itself (fix 7).
  if (!at) { pieceMissing(what); return; }
  S.scrubber.setStatus(`${what}: the ${busyWords()}`);
  clearTimeout(apiRetryTimer);
  apiRetryTimer = window.setTimeout(() => { S.scrubber.setStatus(''); void updateFills(); }, at - clockNow() + 500);
}

/**
 * A fill that did not come (no signal, a connection dropped mid-load): the
 * map's weather is asked again soon, then less often, and not at all after
 * six tries (core/time/retry.ts, Data rule 1); at once when the signal comes
 * back. Meanwhile the chart says what is missing. Before Nov 28 a failed fill
 * was never asked again: the map stayed without weather, and said nothing,
 * until it was moved.
 */
let fillRetry = { timer: 0, tries: 0, said: '' };
/** The run whose weather the map shows. */
let drawnRun = '';
const runId = (r: RunMetadata) => `${r.model}@${r.referenceTime.toISOString()}`;
/**
 * The fill for run `r` did not come. A picture from another run must not stay
 * on the map under this run's age (a new run whose map pieces failed, Nov 28):
 * it goes, and the chart says the map did not load.
 */
function dropOtherRun(r: RunMetadata): void {
  if (!drawnRun || drawnRun === runId(r)) return;
  drawnRun = '';
  precipLayer.setFields([]);
  tempLayer.setProfiles(null);
  windLayer.setProfiles(null);
  groundOff();
  setLine(null);
  delete document.body.dataset.fillRun;
}
function fillFailed(what: string, r?: RunMetadata): void {
  if (r) dropOtherRun(r);
  if (S.usingSaved) return;
  clearTimeout(fillRetry.timer);
  const wait = retryDelay(fillRetry.tries++);
  fillRetry.said = !navigator.onLine ? `No signal · ${what} on the map will load when it is back`
    : wait === null ? `${what} on the map did not load · move the map to try again`
    : `${what} on the map did not load · trying again shortly`;
  S.scrubber.setStatus(fillRetry.said);
  if (wait !== null && navigator.onLine) fillRetry.timer = window.setTimeout(() => void updateFills(), wait);
}
/** A fill came: the tries start afresh, and the chart's words about it go. */
function fillCame(r: RunMetadata): void {
  drawnRun = runId(r);
  clearTimeout(fillRetry.timer);
  if (fillRetry.said && S.scrubber.status === fillRetry.said) S.scrubber.setStatus('');
  fillRetry = { timer: 0, tries: 0, said: '' };
  clearTimeout(pieceRetry.timer);
  if (pieceRetry.said && S.scrubber.status === pieceRetry.said) S.scrubber.setStatus('');
  pieceRetry = { ...pieceRetry, timer: 0, said: '' };
}

/**
 * Part of a fill did not come (Performance fix 7, Dec 10): a model's nodes
 * the forecast service refused or that timed out, with no time given to ask
 * again. The view is asked again by itself with the same waits as a failed
 * fill (3 s, then twice as long each time, six tries: core/time/retry.ts) and
 * then says so. The tries count per layer, time and view: moving the map,
 * another layer or another hour starts them afresh. Before, one refused
 * piece left "Wind for this view is not available" until the map was moved
 * (Dec 5, zooming wind out on the borders test).
 */
let pieceRetry = { timer: 0, tries: 0, key: '', said: '' };
const pieceKey = () => {
  const c = S.map.getCenter();
  return `${S.active.id}|${S.cursor.time?.getTime() ?? ''}|${c.lng.toFixed(4)},${c.lat.toFixed(4)}|${S.map.getZoom().toFixed(2)}`;
};
/** `what`: the layer to name on the chart; null asks again without a word (a line drawn over another layer's fill). */
function pieceMissing(what: string | null): void {
  const key = pieceKey();
  if (key !== pieceRetry.key) { clearTimeout(pieceRetry.timer); pieceRetry = { timer: 0, tries: 0, key, said: '' }; }
  clearTimeout(pieceRetry.timer);
  const wait = retryDelay(pieceRetry.tries++);
  if (what) {
    pieceRetry.said = wait === null ? `${what} for this view is not available · move the map to try again`
      : `${what}: part of the map did not load · trying again shortly`;
    S.scrubber.setStatus(pieceRetry.said);
  }
  if (wait !== null) pieceRetry.timer = window.setTimeout(() => void updateFills(), wait);
}
addEventListener('online', () => {
  if (!fillRetry.said) return;
  fillRetry.tries = 0;
  void updateFills();
});

/** The model's ground under the mosaic, per mosaic and model grid (computed once each). */
export let windGround: { key: string; data: Float32Array } | null = null;

/**
 * The model's ground under the mosaic for each model's grid (computed once each), joined by the mask where models differ.
 * Each is as large as the mosaic (up to 26 MB), so only the mosaic now in use keeps them, a few at most
 * (Performance task 16: before Dec 11, up to eight of past places' were kept, and a joined one for every
 * pan near a model's border, with no limit).
 */
const groundCache = new Map<string, Float32Array>();
const GROUND_KEPT = 4;
let groundMosaic = '';
function keepGround(k: string, g: Float32Array): void {
  groundCache.delete(k);
  groundCache.set(k, g);
  while (groundCache.size > GROUND_KEPT) groundCache.delete(groundCache.keys().next().value!);
}
const maskIds = new WeakMap<SourceMask, number>();
let maskCount = 0;
const maskId = (mk: SourceMask) => { let id = maskIds.get(mk); if (id === undefined) maskIds.set(mk, (id = ++maskCount)); return id; };
const gridKmOf = (id: ModelId) => REGISTRY[id]?.gridKm || 2.5;
/** Being smoothed in the worker, by mosaic and grid. */
const groundsComing = new Map<string, Promise<void>>();
/** Has the models' grounds under this mosaic ready for groundFor, smoothed off the page. */
async function groundsReady(m: Mosaic, ids: readonly ModelId[]): Promise<void> {
  await Promise.all([...new Set(ids.map(gridKmOf))].map((km) => {
    const k = `${m.key}|${km}`;
    if (m.key === groundMosaic && groundCache.has(k)) return undefined;
    let p = groundsComing.get(k);
    if (!p) {
      p = groundLater(m, km).then((g) => {
        // Another view's by now: not kept.
        if (mosaic?.key !== m.key) return;
        if (m.key !== groundMosaic) { groundCache.clear(); groundMosaic = m.key; }
        keepGround(k, g);
      }).finally(() => groundsComing.delete(k));
      groundsComing.set(k, p);
    }
    return p;
  }));
}
function groundFor(m: Mosaic, plan: ViewPlan, got: { src: PlanSource }[]): { key: string; data: Float32Array } {
  if (m.key !== groundMosaic) { groundCache.clear(); groundMosaic = m.key; }
  const kmOf = gridKmOf;
  const own = (km: number) => {
    const k = `${m.key}|${km}`;
    let g = groundCache.get(k);
    if (!g) g = modelGround(m, km);
    keepGround(k, g);
    return g;
  };
  if (plan.single || got.length === 1) { const km = kmOf(got[0]!.src.id); return { key: `${m.key}|${km}`, data: own(km) }; }
  const key = `${m.key}|mask${maskId(plan.mask)}|${got.map((x) => `${x.src.id}:${kmOf(x.src.id)}`).join(',')}`;
  const hit = groundCache.get(key);
  if (hit) { keepGround(key, hit); return { key, data: hit }; }
  const byId = new Map(got.map((x) => [x.src.id as string, own(kmOf(x.src.id))]));
  const first = byId.get(got[0]!.src.id)!;
  const data = new Float32Array(m.width * m.height);
  const [x0, y0, x1, y1] = m.merc;
  for (let r = 0; r < m.height; r++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * (y0 + ((r + 0.5) / m.height) * (y1 - y0))))) * 180) / Math.PI;
    for (let c = 0; c < m.width; c++) {
      const lon = (x0 + ((c + 0.5) / m.width) * (x1 - x0)) * 360 - 180;
      const id = maskAt(plan.mask, lon, lat);
      data[r * m.width + c] = (id ? byId.get(id) ?? first : first)[r * m.width + c]!;
    }
  }
  keepGround(key, data);
  return { key, data };
}

/** Who wants the forecast wind on map positions (the 3D streaks, app/effects), each time the wind layer reads it. */
const windListeners = new Set<(w: MercatorWind) => void>();
export function onForecastWind(fn: (w: MercatorWind) => void): void { windListeners.add(fn); }

/** Several models' wind for the streaks, each grid point from the model the mask names there (the streaks follow the border). */
function joinWind(parts: { id: string; w: MercatorWind }[], plan: ViewPlan): MercatorWind | null {
  if (!parts.length) return null;
  if (parts.length === 1 || plan.single) return parts[0]!.w;
  const base = parts[0]!.w;
  const u = new Float32Array(base.u.length), v = new Float32Array(base.v.length);
  let su = 0, sv = 0, ss = 0;
  for (let r = 0; r < base.rows; r++) {
    const my = base.y0 + (r / (base.rows - 1)) * (base.y1 - base.y0);
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI;
    for (let c = 0; c < base.cols; c++) {
      const lon = (base.x0 + (c / (base.cols - 1)) * (base.x1 - base.x0)) * 360 - 180;
      const id = maskAt(plan.mask, lon, lat);
      const w = (parts.find((p) => p.id === id) ?? parts[0]!).w;
      const k = r * base.cols + c;
      u[k] = w.u[k]!; v[k] = w.v[k]!;
      su += u[k]!; sv += v[k]!; ss += Math.hypot(u[k]!, v[k]!);
    }
  }
  const n = base.cols * base.rows;
  return { ...base, u, v, meanKmh: ss / n, meanFromDeg: ((Math.atan2(-su, -sv) * 180) / Math.PI + 360) % 360 };
}

/** The wind fill: profiles at a lattice of nodes, wind at the terrain per pixel on the GPU, and the wind for the 3D streaks; each model in its own part of the screen. */
export async function updateWind(when: Date, mine: number, cachedOnly = false) {
  const view = marginView();
  if (!view) { windLayer.setProfiles(null); showPlan(null); return; }
  const plan = viewPlan(wind, when, view, !zoomedOut());
  if (zoomedOut() || plainModel(plan)) { setDrawn(null); await windOut(when, view, mine, cachedOnly); return; }
  windGroundLayer.setFields([]);
  showPlan(plan);
  if (!plan.sources.length) { windLayer.setProfiles(null); return; }
  const lattice = latticeFor(view);
  const [m, grids] = await Promise.all([elevationMosaic(view, S.map.getZoom(), mosaic), planGrids(plan, lattice, nodeNeeds(wind), cachedOnly)]);
  if (mine !== fillSeq || S.active.id !== 'wind') return;
  if (cachedOnly && grids.some((g) => !g)) return;
  mosaic = m;
  showElevation(m);
  const got = plan.sources.flatMap((src, k) => {
    const grid = grids[k];
    const profilesAt = grid ? nodeProfiles(grid) : null;
    return grid && profilesAt && windComplete(profilesAt) ? [{ src, grid, profilesAt }] : [];
  });
  if (!got.length) {
    windLayer.setProfiles(null);
    unavailable('Wind');
    return;
  }
  if (!cachedOnly) {
    await groundsReady(m, got.map((x) => x.src.id));
    if (mine !== fillSeq || S.active.id !== 'wind') return;
  }
  const ground = groundFor(m, plan, got);
  windGround = ground;
  windLayer.setElevation(m, ground.data, ground.key);
  windLayer.gusts = app.settingsFor(wind).map === 'gusts';
  windLayer.setParts(got.map(({ src, grid, profilesAt }) => ({ key: src.id, index: src.index, lattice: packWind(grid, profilesAt) })), plan.single ? null : plan.mask);
  setDrawn({ layer: 'wind', plan, mosaic: m, ground: ground.data, parts: got.map(({ src, grid, profilesAt }) => ({ id: src.id, grid, profilesAt })) });
  fillCame(plan.sources[0]!.run);
  if (got.length < plan.sources.length) { console.warn('wind: no nodes from', plan.sources.filter((x) => !got.some((g) => g.src === x)).map((x) => `${x.id}${grids[plan.sources.indexOf(x)] ? ' (incomplete)' : ''}`).join(', ')); unavailable('Wind'); }
  document.body.dataset.fill = 'ready';
  // The 3D streaks and In view need the wind over the view: not while dragging (the release does it).
  if (!cachedOnly) {
    const c = S.map.getCanvas();
    const w = c.clientWidth, h = c.clientHeight;
    const placeUnder = placesUnder(S.map);
    const cells = got.flatMap(({ src, grid, profilesAt }) => screenWind(grid, profilesAt, m, ground.data, w, h, placeUnder)
      .filter((x) => plan.single || maskAt(plan.mask, x.lon, x.lat) === src.id));
    if (windListeners.size) {
      const mw = joinWind(got.flatMap(({ src, grid, profilesAt }) => { const one = mercatorWind(grid, profilesAt, m, ground.data, view); return one ? [{ id: src.id, w: one }] : []; }), plan);
      if (mw) for (const fn of windListeners) fn(mw);
    }
    S.view = { cells: cells.map((x) => ({ lon: x.lon, lat: x.lat, value: x.gust, second: x.dir })) };
    app.scheduleDetails();
  }
  nodesAhead(plan, lattice, nodeNeeds(wind));
}

/** The lattice of profile nodes over the screen plus the panning margin, and the box it covers. */
export function marginView(): Box | null {
  const b = onScreen(S.map);
  const padX = (b.getEast() - b.getWest()) * PAN_MARGIN;
  const padY = (b.getNorth() - b.getSouth()) * PAN_MARGIN;
  // Anywhere on the Earth (task 8): up to the map's edge near the poles, and
  // at most once round it (the globe zoomed out). Past the 180° line the
  // nodes keep the screen's longitudes; they are asked for brought back into
  // -180..180 (app/data/profile-source.ts).
  const c = S.map.getCenter().lng;
  const west = Math.max(c - 180, b.getWest() - padX), east = Math.min(c + 180, b.getEast() + padX);
  const view: Box = [west, Math.max(-MAP_LAT, b.getSouth() - padY), east, Math.min(MAP_LAT, b.getNorth() + padY)];
  if (view[0] >= view[2] || view[1] >= view[3]) return null;
  // With saved data only, the fill covers the saved area in view (its nodes
  // must fall inside it, so the lattice is laid over the area, not the screen).
  if (S.usingSaved) {
    const overlap = (a: SavedArea): Box => [Math.max(a.bbox[0], view[0]), Math.max(a.bbox[1], view[1]), Math.min(a.bbox[2], view[2]), Math.min(a.bbox[3], view[3])];
    const size = (x: Box) => Math.max(0, x[2] - x[0]) * Math.max(0, x[3] - x[1]);
    const best = S.savedAreas.map(overlap).sort((x, y) => size(y) - size(x))[0];
    return best && size(best) > 0 ? best : null;
  }
  return view;
}

/**
 * Precipitation on the terrain: rain or snow at each spot from the wet-bulb at
 * its real height (the same rule as the snow line, so line and colours agree),
 * and the line chosen in settings. Needs humidity at the nodes; without it the
 * colours keep the model's own split (and so does a model without height
 * data, ECMWF IFS). Each model in its own part of the screen.
 */
export async function updatePrecipLine(plan: ViewPlan, mine: number, cachedOnly = false) {
  if (zoomedOut()) { await precipLineOut(plan, mine, cachedOnly); return; }
  const view = plan.box;
  const withProfile = { ...plan, sources: plan.sources.filter((x) => REGISTRY[x.id].profile) };
  if (!withProfile.sources.length) { setLine(null); precipLayer.setShare(null); return; }
  const lattice = latticeFor(view);
  const [m, grids] = await Promise.all([elevationMosaic(view, S.map.getZoom(), mosaic), planGrids(withProfile, lattice, nodeNeeds(precipitation), cachedOnly)]);
  if (mine !== fillSeq || S.active.id !== 'precipitation') return;
  if (cachedOnly && grids.some((g) => !g)) return;
  if (grids.some((g) => !g) && S.profiles.apiRetryAt) { clearTimeout(apiRetryTimer); apiRetryTimer = window.setTimeout(() => void updateFills(), S.profiles.apiRetryAt - clockNow() + 500); }
  else if (grids.some((g) => !g) && !S.usingSaved) pieceMissing(null);
  mosaic = m;
  // The temperature layer's terrain (hidden here) is handed over at once, as before the worker.
  showElevation(m);
  const got = withProfile.sources.map((src, k) => ({ src, grid: grids[k]! })).filter((x) => !!x.grid);
  // Worked out in a worker (Performance fix 2): the picture already shown stays until the new one is ready.
  const lines = await planLines(got, plan, m);
  if (lines === undefined || mine !== fillSeq || S.active.id !== 'precipitation') return;
  const res = applyLines(lines, lines ? freezingRange(got.map((x) => x.grid)) : undefined);
  precipLayer.setShare(res?.share ?? null);
  if (drawn?.layer === 'precipitation') setDrawn({ ...drawn, share: res?.share ?? null, grids: got.map(({ src, grid }) => ({ id: src.id, grid })) });
  // In view: type each on-screen cell by the same field.
  if (res?.share) typeInView(res.share);
}

/** The snow part of what falls at a place, 0 to 1, from the share field the colours use (the same rule as the snow line); null where it has none. */
export function shareAt(sh: NonNullable<LineResult['share']>, lon: number, lat: number): number | null {
  const x = (lon + 180) / 360;
  const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  const rr = Math.floor(((y - sh.merc[1]) / (sh.merc[3] - sh.merc[1])) * sh.height);
  // Past the 180° line the share's box keeps the screen's longitudes: a whole turn either side.
  for (const turn of [0, -1, 1]) {
    const c = Math.floor(((x + turn - sh.merc[0]) / (sh.merc[2] - sh.merc[0])) * sh.width);
    const v = c >= 0 && rr >= 0 && c < sh.width && rr < sh.height ? sh.data[rr * sh.width + c]! : -1;
    if (v >= 0) return v;
  }
  return null;
}

/** In view: each on-screen rain cell's snow part. */
function typeInView(sh: NonNullable<LineResult['share']>): void {
  S.view.cells = S.view.cells.map((cell) => { const f = shareAt(sh, cell.lon, cell.lat); return f === null ? cell : { ...cell, second: cell.value * f }; });
  app.scheduleDetails();
}

/** Each node's wind by height for the feels-like; the 10 m wind at every height where a node has no more than that. */
function feelsWind(grid: NodeData): WindProfile[] {
  const all = nodeProfiles(grid);
  if (windComplete(all)) return all;
  return all.map((p, n) => {
    if (windComplete([p])) return p;
    const speed = grid.values[n]?.wind_speed_10m ?? 0;
    return { ...p, u: Array.from(p.gh, () => speed), v: Array.from(p.gh, () => 0), u10: speed, v10: 0, speed10: speed, gust10: speed };
  });
}

function packLatticeUntimed(grid: NodeData, winds?: WindProfile[]) {
  const nl = PROFILE_LEVELS.length;
  const row = nl + 1;
  const data = new Float32Array(grid.profiles.length * row * 4);
  grid.profiles.forEach((p, n) => {
    const w = winds?.[n];
    for (let k = 0; k < nl; k++) {
      const o = (n * row + k) * 4;
      data[o] = p.gh[k]!; data[o + 1] = p.temp[k]!; data[o + 2] = w?.u[k] ?? 0; data[o + 3] = w?.v[k] ?? 0;
    }
    // Last texel: 10 m wind and dew point, for the feels-like map.
    const v = grid.values[n] ?? {};
    const t2 = v.temperature_2m, rh = v.relative_humidity_2m;
    const o = (n * row + nl) * 4;
    data[o] = w?.u10 ?? 0; data[o + 1] = w?.v10 ?? 0;
    data[o + 2] = t2 !== undefined && rh !== undefined ? dewPoint(t2, rh) : -50;
  });
  return { lons: grid.lons, lats: grid.lats, levels: nl, data };
}


const LINE_SOURCES = ['freezing-line', 'snow-line'] as const;

/** The lines asked for in the map panel. */
const wantedLines = (): LineKind[] => [...(features.get('freezingLine') ? ['0c' as const] : []), ...(features.get('snowLine') ? ['wetbulb' as const] : [])];

/**
 * The lines' own nodes: 0.32° apart (about 25 km) at every zoom close in, so
 * the line stays where it is as the map zooms, the way a contour line does
 * (Kaden, Dec 22 2026). The fills' nodes get closer together with every zoom,
 * and the level read between them moved by hundreds of metres. Zoomed out,
 * the spacing doubles until the nodes are few enough to ask for.
 */
const LINE_SPACING = 0.32;
const LINE_NODES = 80;
function lineLattice(view: Box): { lats: number[]; lons: number[] } {
  for (let d = LINE_SPACING; ; d *= 2) {
    // latticeAxis doubles 0.01° up to the spacing asked for: 0.32° is one of its steps, shared with the fills' nodes.
    const axis = (a: number, b: number) => Array.from({ length: Math.ceil(b / d) - Math.floor(a / d) + 1 }, (_, i) => Math.round((Math.floor(a / d) + i) * d * 1e6) / 1e6);
    const lats = axis(view[1], view[3]), lons = axis(view[0], view[2]);
    if (lats.length * lons.length <= LINE_NODES) return { lats, lons };
  }
}

const NO_LINES = (): Record<LineKind, LineFeatures> => ({ '0c': { type: 'FeatureCollection', features: [] }, wetbulb: { type: 'FeatureCollection', features: [] } });
let linesShown = false;
function putLines(l: Record<LineKind, LineFeatures>): void {
  linesShown = l['0c'].features.length + l.wetbulb.features.length > 0;
  (S.map.getSource('freezing-line') as GeoJSONSource | undefined)?.setData(l['0c']);
  (S.map.getSource('snow-line') as GeoJSONSource | undefined)?.setData(l.wetbulb);
}

/** The real ground a model's cells stand on is read at this zoom (about 100 m a value), or coarser over a wide view. */
const CELL_GROUND_ZOOM = 9;
/** The ground under the cells last asked for: the same at every hour. */
let cellGround: { key: string; heights: number[] } = { key: '', heights: [] };
/**
 * What the lines need to work out temperature (and humidity) by height for a model without
 * height data picked by hand (HRDPS West, ECMWF IFS), from its own 2 m values
 * and the real ground under each of its cells (core/temperature/ground-profile.ts).
 * Until Jan 1, 2027 the lines were traced straight from the 2 m values, so they
 * followed the model's ground and not the mountain's height (Kaden, Dec 31 2026:
 * "They are based on model not elevation"). Null when not all of it came.
 */
async function cellPacks(plan: ViewPlan, { lons, lats }: { lons: number[]; lats: number[] }, snow: boolean): Promise<{ id: string; pack: CellPack }[] | null> {
  // Every node with the cells round it, so a line does not move as the map does.
  const pad = 0.4, wide = pad / Math.max(0.1, Math.cos((lats[0]! * Math.PI) / 180));
  const box: Box = [lons[0]! - wide, Math.max(-MAP_LAT, lats[0]! - pad), lons[lons.length - 1]! + wide, Math.min(MAP_LAT, lats[lats.length - 1]! + pad)];
  const [ground, got] = await Promise.all([elevationMosaic(box, CELL_GROUND_ZOOM), groundPieces(plan, lineVars(snow), false, box)]);
  if (!got) return null;
  return plan.sources.flatMap((src) => {
    const lon: number[] = [], lat: number[] = [], temp: number[] = [], rh: number[] = [];
    const mine = got.filter((g) => g.src.id === src.id);
    for (const { own: f, req } of mine) {
      const [w, s, e, n] = f.bbox, t = f.values.temperature_2m, h = f.values.relative_humidity_2m;
      for (let j = 0; t && j < f.ny; j++) {
        const y = s + ((j + 0.5) / f.ny) * (n - s);
        if (y < box[1] || y > box[3]) continue;
        for (let i = 0; i < f.nx; i++) {
          const x = w + ((i + 0.5) / f.nx) * (e - w) + req.shift, k = j * f.nx + i;
          if (x < box[0] || x > box[2] || !Number.isFinite(t[k]!)) continue;
          lon.push(x); lat.push(y); temp.push(t[k]!); rh.push(h?.[k] ?? NaN);
        }
      }
    }
    if (!lon.length) return [];
    const key = `${src.id}|${ground.key}|${mine.map((g) => g.req.key).join(';')}|${box.join(',')}|${lon.length}`;
    if (cellGround.key !== key) cellGround = { key, heights: lon.map((x, i) => meanGround(ground, x, lat[i]!, REGISTRY[src.id].gridKm)) };
    return [{ id: src.id, pack: { lons, lats, cells: { lon, lat, height: cellGround.heights, temp, rh: snow && mine.every((g) => g.own.values.relative_humidity_2m) ? rh : null } } }];
  });
}

/**
 * Whether the card's button names a forecast model for this layer: the lines are then that model's. Elsewhere
 * (the plain map, radar, a layer with sources of its own) they are the one picked for Temperature. Until Jan 1, 2027
 * the Summary said HRDPS while its lines came from the model picked on Temperature (Kaden's photo, Dec 31 2026).
 */
const namesModel = (l: typeof S.active): boolean => !!l.picksModel || !(l.mapOnly || l.frames || l.ownData);

let lineSeq = 0;
let lineRetry = 0;
/**
 * The 0 °C and snow lines, on every layer (Kaden, Dec 22 2026): from the
 * temperature profiles of the models on screen at the cursor's time, whatever
 * the layer shows. Worked out when the map comes to rest or the time moves, not
 * during a drag: until then the lines move with the map.
 */
export async function updateLines(): Promise<void> {
  clearTimeout(lineRetry);
  const mine = ++lineSeq;
  const clear = () => { if (linesShown) putLines(NO_LINES()); };
  const kinds = wantedLines();
  if (!S.mapReady || !kinds.length) { clear(); return; }
  if (!S.cursor.time) return;
  // Runs on their way: asked again when they are in.
  if (runsPending()) return;
  const when = mapTime(S.cursor.time);
  // A past day (avalanche bulletins) is before the forecast: no line, rather than today's.
  const weather = S.active === precipitation || S.active === temperature || S.active === wind;
  if (!weather && when.getTime() - S.cursor.time.getTime() > 3 * 3_600_000) { clear(); return; }
  const view = marginView();
  if (!view) { clear(); return; }
  try {
    const plan = viewPlan(namesModel(S.active) ? S.active : temperature, when, view, !zoomedOut());
    if (!plan.sources.length) { clear(); return; }
    const snow = kinds.includes('wetbulb');
    if (zoomedOut()) {
      const got = await groundPieces(plan, S.active === wind ? lineVars(snow) : outVars(), false);
      if (mine !== lineSeq || !got) return;
      const b = onScreen(S.map);
      putLines(groundLines(got.map((g) => toGround(g.own, g.req.shift)), kinds, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).lines);
      return;
    }
    const lattice = lineLattice(view);
    if (plainModel(plan)) {
      const [m, packs] = await Promise.all([elevationMosaic(view, S.map.getZoom(), mosaic), cellPacks(plan, lattice, snow)]);
      if (mine !== lineSeq || !packs) return;
      if (!packs.length) { clear(); return; }
      const each = await steadyLinesFor(packs.map((x) => x.pack), m, kinds);
      if (!each || mine !== lineSeq) return;
      putLines(plan.single ? each[0]! : joinLines(packs.map(({ id }, k) => ({ id, res: { lines: each[k]!, cells: [], share: null } })), plan.mask).lines);
      return;
    }
    const withProfile = { ...plan, sources: plan.sources.filter((x) => REGISTRY[x.id].profile) };
    const [m, grids] = await Promise.all([
      elevationMosaic(view, S.map.getZoom(), mosaic),
      planGrids(withProfile, lattice, [...nodeNeeds(temperature, false), ...(snow ? PROFILE_RH_VARIABLES : [])], false),
    ]);
    if (mine !== lineSeq) return;
    const got = withProfile.sources.flatMap((src, k) => (grids[k] ? [{ src, grid: grids[k] }] : []));
    // The forecast service is busy: asked again when it may be.
    if (got.length < withProfile.sources.length && S.profiles.apiRetryAt) lineRetry = window.setTimeout(() => void updateLines(), S.profiles.apiRetryAt - clockNow() + 500);
    if (!got.length) { clear(); return; }
    const each = await steadyLinesFor(got.map((x) => packLineGrid(x.grid)), m, kinds);
    if (!each || mine !== lineSeq) return;
    putLines(plan.single || each.length === 1 ? each[0]! : joinLines(got.map(({ src }, k) => ({ id: src.id, res: { lines: each[k]!, cells: [], share: null } })), plan.mask).lines);
  } catch (err) {
    console.error(err);
    if (mine === lineSeq) clear();
  }
}

/** In view's temperatures from the node profiles over the terrain: one model. */
export function setLine(grid: NodeData | null) {
  if (!grid || !mosaic) { applyLines(null); return null; }
  return applyLines(levelLine(grid, mosaic, []), freezingRange([grid]));
}

/**
 * The lines, In view's temperatures and the snow share from several models,
 * each kept to its own part of the screen (Dec 5, model borders): a line stops
 * at the border and the other model's line takes over. Undefined when a newer
 * fill replaced this one; null with no grid.
 */
async function planLines(got: { src: PlanSource; grid: NodeData }[], plan: ViewPlan, m: Mosaic): Promise<LineResult | null | undefined> {
  if (!got.length) return null;
  const each = await linesFor(got.map((x) => x.grid), m, []);
  // A newer fill replaced this one before its turn.
  if (!each) return undefined;
  const results = got.map(({ src }, k) => ({ id: src.id as string, res: each[k]! }));
  return plan.single || results.length === 1 ? results[0]!.res : stopwatch.time('Rain or snow at height: join the models', () => joinLines(results, plan.mask));
}

/** Freezing levels over the nodes, lowest and highest. */
function freezingRange(grids: NodeData[]): [number, number] | undefined {
  const fl = grids.flatMap((g) => g.profiles.map((p) => freezingLevel(p))).filter((x): x is number => x !== null);
  return fl.length ? [Math.min(...fl), Math.max(...fl)] : undefined;
}

/** Each model's lines, cells and share, kept where the mask names it. */
export function joinLines(results: { id: string; res: LineResult }[], mask: SourceMask): LineResult {
  const own = (id: string, lon: number, lat: number) => maskAt(mask, lon, lat) === id;
  const clip = (kind: LineKind): LineFeatures => ({
    type: 'FeatureCollection',
    features: results.flatMap(({ id, res }) => res.lines[kind].features.flatMap((f) => {
      const runs: [number, number][][] = [];
      let cur: [number, number][] = [];
      for (const c of f.geometry.coordinates) {
        if (own(id, c[0], c[1])) cur.push(c);
        else { if (cur.length > 1) runs.push(cur); cur = []; }
      }
      if (cur.length > 1) runs.push(cur);
      return runs.map((coordinates) => ({ ...f, geometry: { type: 'LineString' as const, coordinates } }));
    })),
  });
  const cells = results.flatMap(({ id, res }) => res.cells.filter((c) => own(id, c.lon, c.lat)));
  const first = results.find((r) => r.res.share)?.res.share;
  let share: LineResult['share'] = null;
  if (first) {
    const data = new Float32Array(first.width * first.height).fill(-1);
    const [x0, y0, x1, y1] = first.merc;
    for (let r = 0; r < first.height; r++) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * (y0 + ((r + 0.5) / first.height) * (y1 - y0))))) * 180) / Math.PI;
      for (let c = 0; c < first.width; c++) {
        const lon = (x0 + ((c + 0.5) / first.width) * (x1 - x0)) * 360 - 180;
        const id = maskAt(mask, lon, lat);
        const sh = results.find((x) => x.id === id)?.res.share;
        if (sh && sh.width === first.width && sh.height === first.height) data[r * first.width + c] = sh.data[r * first.width + c]!;
      }
    }
    share = { ...first, data };
  }
  return { lines: { '0c': clip('0c'), wetbulb: clip('wetbulb') }, cells, share };
}

/** Put lines on the map, and In view's temperatures (on screen only, not the panning margin). */
function applyLines(res: LineResult | null, freezing?: [number, number]): LineResult | null {
  if (!res) return null;
  const b = onScreen(S.map);
  const seen = (c: { lon: number; lat: number }) => c.lon >= b.getWest() && c.lon <= b.getEast() && c.lat >= b.getSouth() && c.lat <= b.getNorth();
  S.view = { cells: S.active.id === 'temperature' ? res.cells.filter(seen) : S.view.cells, freezing };
  app.scheduleDetails();
  return res;
}

/**
 * `moving`: called during a drag. Profile nodes then come from memory only, so
 * a long pan does not fire request after request at the point API (it has a
 * per-minute limit); the release fetches what is new.
 */
async function updateFillsUntimed(moving: boolean, drawing: Promise<unknown>[]) {
  if (!S.mapReady) return;
  stopReadingAhead();
  drawing.push(S.air.update(S.active.id === airQuality.id, S.cursor.time ?? null, moving));
  drawing.push(S.sun.update(S.active === sun, S.cursor.time ?? null, moving));
  drawing.push(S.snow.update(S.active.id === 'snow', S.cursor.time ?? null, moving));
  drawing.push(S.tide.update(S.active.id === 'tide', S.cursor.time ?? null, moving));
  // The Waves layer's own; over the tide's heights; and under any other layer as part of the map (app/map/map-settings.ts).
  const inLook = !S.active.ownWater && wavesInLook();
  drawing.push(S.waves.update(S.active.id === 'waves' || (S.active.id === 'tide' && S.tide.waves.on()) || inLook, S.cursor.time ?? null, moving, S.active.id === 'tide' ? S.tide.waves : inLook ? S.waves.look : null));
  S.rivers.update(S.active.id === 'rivers', S.cursor.time ?? null);
  drawing.push(S.clouds.update(S.active.id === 'clouds' || features.get('clouds'), S.active.id === 'clouds', S.cursor.time ?? null, moving));
  // Before the radar's way out below, so its colours and reports leave the map for the radar too.
  S.avy.update(S.active.id === 'avalanche', S.cursor.time ?? new Date());
  if (S.active.frames) {
    // Radar alone fills the map: the forecast fills step aside (and any still on their way are dropped).
    ++fillSeq;
    setDrawn(null);
    setShownPlan(null);
    precipLayer.setFields([]);
    precipLayer.setShare(null);
    tempLayer.visible = false;
    windLayer.visible = false;
    windLayer.setProfiles(null);
    groundOff();
    setLine(null);
    showRadarFrame(moving);
    return;
  }
  hideRadar();
  // Avalanche: issued bulletins, not model grids; the weather fills step aside. The Map layer: no weather at all.
  if (S.active.ownData || S.active.ownFill || S.active.mapOnly) {
    // Weather still on its way for the layer left behind is dropped.
    ++fillSeq;
    setDrawn(null);
    windLayer.visible = false;
    setShownPlan(null);
    if (S.active.mapOnly) clearBorder(S.map);
    windLayer.setProfiles(null);
    tempLayer.visible = false;
    precipLayer.setFields([]);
    groundOff();
    setLine(null);
    return;
  }
  if (!S.cursor.time) return;
  // The runs of models now in view are on their way: the fill comes when they do (loadRun draws it).
  if (!moving && runsPending()) { document.body.dataset.fill = ''; return; }
  const when = mapTime(S.cursor.time);
  if (!runAt(when)) { showPlan(null); return; }
  windLayer.visible = S.active.id === 'wind';
  if (drawn && (drawn.layer !== S.active.id || zoomedOut())) setDrawn(null);
  if (S.active.id === 'wind') {
    precipLayer.setFields([]);
    tempLayer.visible = false;
    tempGroundLayer.setFields([]);
    setLine(null);
    await updateWind(when, ++fillSeq, moving).catch((err) => { console.error(err); fillFailed('Wind', runAt(when) ?? undefined); });
    return;
  }
  windLayer.setProfiles(null);
  windGroundLayer.setFields([]);
  if (S.active.id === 'temperature') {
    precipLayer.setFields([]);
    tempLayer.visible = true;
    await updateTemperature(when, ++fillSeq, moving).catch((err) => { console.error(err); fillFailed('Temperature', runAt(when) ?? undefined); });
    return;
  }
  tempLayer.visible = false;
  tempGroundLayer.setFields([]);
  const view = marginView();
  if (!view) { precipLayer.setFields([]); showPlan(null); return; }
  const plan = viewPlan(precipitation, when, view, false);
  showPlan(plan);
  const b = onScreen(S.map);
  const screen: Box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const zoom = S.map.getZoom();
  // Each model's part of the view, in one piece or two across the 180° line (core/geo/grid-request.ts).
  const asks = plan.sources.flatMap((src) => pieceRequests(plan, src, screen, zoom).map((req) => ({ src, req })));
  if (!asks.length) { precipLayer.setFields([]); setLine(null); precipLayer.setShare(null); return; }
  const mine = ++fillSeq;
  const main = plan.sources[0]!;
  try {
    // A model whose piece did not come is left out; the others are still drawn (one failing model never blanks the map).
    const settled = await Promise.allSettled(asks.map(({ src, req }) => getField(src.run, src.step, req)));
    if (mine !== fillSeq) return;
    const kept = asks.flatMap((a, i) => { const r = settled[i]!; return r.status === 'fulfilled' ? [{ ...a, f: r.value }] : []; });
    if (!kept.length) throw (settled.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason;
    const lost = [...new Set(asks.filter((_, i) => settled[i]!.status === 'rejected').map(({ src }) => src.id))];
    if (lost.length) console.warn('precipitation: no map piece from', lost.join(', '));
    const got = kept.map(({ f }) => f);
    precipLayer.setFields(got.map((f, i) => {
      const { src, req } = kept[i]!;
      const d = shifted(precip.precipDrawField(f.field, `${f.key}|${src.id}`), req.shift);
      return src.index >= 0 ? { ...d, maskIndex: src.index } : d;
    }), plan.single ? null : plan.mask);
    // The snow line's share, and the air it is worked out from, follow; until then a place keeps the last ones.
    const before = drawn?.layer === 'precipitation' ? drawn : null;
    if (!zoomedOut()) setDrawn({ layer: 'precipitation', plan, share: before?.share ?? null, grids: before?.grids ?? [], parts: kept.map(({ src, req, f }) => ({ id: src.id, field: f.field, shift: req.shift })) });
    fillCame(main.run);
    document.body.dataset.fill = 'ready';
    // The run the map shows, for tests (e2e/new-run.spec.ts).
    document.body.dataset.fillRun = `${main.id}@${main.run.referenceTime.toISOString()}`;
    // The hour the map shows (e2e/play.spec.ts).
    document.body.dataset.fillStep = when.toISOString();
    // In view: the rates on screen, heaviest first; each from the model shown there.
    const cellsT0 = stopwatch.start();
    const cells: ViewSample['cells'] = [];
    got.forEach(({ field }, p) => {
      const { src, req } = kept[p]!;
      const shift = req.shift;
      const rate = field.values.precipitation, swe = field.values.snowfall_water_equivalent;
      for (let j = 0; j < field.ny; j += 1) {
        const lat = field.bbox[1] + ((j + 0.5) / field.ny) * (field.bbox[3] - field.bbox[1]);
        if (lat < b.getSouth() || lat > b.getNorth()) continue;
        for (let k = 0; k < field.nx; k += 1) {
          const lon = field.bbox[0] + ((k + 0.5) / field.nx) * (field.bbox[2] - field.bbox[0]);
          if (lon + shift < b.getWest() || lon + shift > b.getEast()) continue;
          if (!plan.single && maskAt(plan.mask, lon + shift, lat) !== src.id) continue;
          cells.push({ lon, lat, value: (rate?.[j * field.nx + k] ?? 0) / field.stepHours, second: (swe?.[j * field.nx + k] ?? 0) / field.stepHours });
        }
      }
    });
    stopwatch.stop('Precipitation: list what is in view', cellsT0);
    S.view = { ...S.view, cells };
    app.scheduleDetails();
    split = updatePrecipLine(plan, mine, moving).catch((err) => console.error(err));
    // Fetch each model's next step ahead of time, so playing and scrubbing stay smooth, then more of them once the map rests.
    const later = stepsAhead(S.cursor.allSteps, when);
    const fetchStep = (next: Date) => Promise.all(kept.map(({ src, req }) => {
      const step = nearestStep(src.run.validTimes, next);
      return step && step.getTime() !== src.step.getTime() ? getField(src.run, step, req) : undefined;
    }));
    const next = S.cursor.allSteps[S.cursor.allSteps.findIndex((s) => s.getTime() === when.getTime()) + 1];
    if (next) void fetchStep(next).catch(() => undefined);
    if (!moving && !S.usingSaved && zoom >= AHEAD_FROM) readAhead(later, fetchStep, () => S.map.areTilesLoaded() && document.body.dataset.series !== '');
  } catch (err) {
    if (mine !== fillSeq) return;
    console.error(err);
    fillFailed('Precipitation', main.run);
  }
}

/**
 * The grid pieces a model is read for: the screen when it fills the view,
 * else the part of the screen it shows (its box on the mask), so a model is
 * never read where another one is drawn.
 */
function pieceRequests(plan: ViewPlan, src: PlanSource, screen: Box, zoom: number): GridRequest[] {
  if (plan.single) return gridRequests(screen, zoom);
  const r = regionBoxes(plan.mask).get(src.id);
  if (!r) return [];
  const box: Box = [Math.max(r[0], screen[0]), Math.max(r[1], screen[1]), Math.min(r[2], screen[2]), Math.min(r[3], screen[3])];
  if (box[0] >= box[2] || box[1] >= box[3]) return [];
  return gridRequests(box, zoom);
}

/** A piece drawn where the screen shows it: past the 180° line its box moves by a whole turn. */
function shifted<T extends { gridKey: string; bbox: [number, number, number, number] }>(f: T, shift: number): T {
  if (!shift) return f;
  const [w, s, e, n] = f.bbox;
  return { ...f, gridKey: `${f.gridKey}+${shift}`, bbox: [w + shift, s, e + shift, n] };
}
export const scheduleFills = (ms: number) => { clearTimeout(fillTimer); fillTimer = window.setTimeout(() => void updateFills(), ms); };
/** The newest update, with everything it draws. */
let latest: Promise<unknown> = Promise.resolve();
/** The rain's part that is snow, on its way for the newest colours. */
let split: Promise<unknown> = Promise.resolve();
const atMost = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
/** Play passes over an hour that takes longer than this to come. */
const STEP_WAIT = 15_000;
/** What follows the colours is waited for this long: read from the map files, when the forecast service is busy, it takes far longer than the rain itself. */
const FOLLOW_WAIT = 2500;
/** How many of the coming hours are asked for while Play shows one, for the layers that are slow to read. */
const PLAY_AHEAD = 2;
/** Settles once the picture last asked for is on the map, whatever the layer. */
export async function weatherDrawn(): Promise<void> {
  for (let seen: unknown; seen !== latest;) { seen = latest; await seen; }
}
/**
 * For Play (Kaden, Dec 27 2026): draws the cursor's hour, and answers once it is on the map. The clock used to move on
 * every 0.7 s, and an hour that took longer to come was dropped for the next one, so the map stood still.
 */
export async function stepShown(): Promise<void> {
  if (!S.mapReady) return;
  clearTimeout(fillTimer);
  void updateFills();
  const at = S.cursor.index;
  await Promise.race([weatherDrawn(), atMost(STEP_WAIT)]);
  await Promise.race([new Promise<void>((done) => { S.map.once('render', () => done()); S.map.triggerRepaint(); }), atMost(500)]);
  if (S.cursor.index !== at) return;
  const next = S.cursor.allSteps.slice(at + 1, at + 1 + PLAY_AHEAD);
  S.clouds.readAhead(next);
  S.sun.readAhead(next);
}
/** While time is dragged the map draws a step this often at most. */
const HELD_EVERY = 100;
let lastHeld = 0, holding = false;
/**
 * The time moved: a step whose weather is already here is drawn at once, so the map keeps up with the finger
 * (Performance rule 3). One that is not waits until the time rests (scheduleFills), and asks for nothing here.
 */
export function drawHeldStep(): void {
  const now = performance.now();
  if (!S.mapReady || !S.cursor.time || holding || S.map.isMoving() || now - lastHeld < HELD_EVERY || runsPending()) return;
  const id = S.active.id;
  // These draw from memory at every zoom; so do the clouds the map panel puts over another layer.
  const own = id === 'clouds' || id === 'tide' || id === 'waves' || id === 'snow';
  // Temperature and wind look in memory themselves, and keep the picture they have when it is not there.
  if (!own && (zoomedOut() || !(id === 'temperature' || id === 'wind' || (id === 'precipitation' && rainHeld(mapTime(S.cursor.time)))))) return;
  lastHeld = now;
  holding = true;
  void updateFills(true).finally(() => { holding = false; });
}
/** Whether every piece of the rain's picture for this step is in memory. */
function rainHeld(when: Date): boolean {
  const view = marginView();
  if (!view || !runAt(when)) return false;
  const plan = viewPlan(precipitation, when, view, false), b = onScreen(S.map), zoom = S.map.getZoom();
  const asks = plan.sources.flatMap((src) => pieceRequests(plan, src, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom).map((req) => fieldKey(src.run, src.step, req.key)));
  return asks.length > 0 && asks.every((k) => fieldStore.get(k));
}
let lastMoveFill = 0;
let moveFilling = false;
function watchMoves(): void {
S.map.on('moveend', () => scheduleFills(150));
// During a long pan, refresh about twice a second rather than only on release.
S.map.on('move', () => {
  const now = performance.now();
  if (moveFilling || now - lastMoveFill < 500) return;
  lastMoveFill = now;
  moveFilling = true;
  void updateFills(true).finally(() => { moveFilling = false; });
});
}

/** The colours of the freezing or snow line and its label, for a theme. */
const linePaint = (t: Theme) => ({ freezing: colorToken('ink', t), label: colorToken('ink', t), halo: colorToken('surface', t) });

/** Theme changed: the lines follow. */
export function recolourFills(t: Theme): void {
  recolourBorder(S.map, t);
  const c = linePaint(t);
  for (const id of LINE_SOURCES) {
    if (S.map.getLayer(id)) S.map.setPaintProperty(id, 'line-color', c.freezing);
    if (S.map.getLayer(`${id}-label`)) { S.map.setPaintProperty(`${id}-label`, 'text-color', c.label); S.map.setPaintProperty(`${id}-label`, 'text-halo-color', c.halo); }
  }
}

export function addFreezingLineLayers(beforeId?: string) {
  const c = linePaint(mapTheme());
  // The snow line is solid, the freezing line dashed, so two lines in view stay apart.
  for (const [id, dash] of [['freezing-line', [3, 2.5]], ['snow-line', [1, 0]]] as const) {
    S.map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    S.map.addLayer({ id, type: 'line', source: id, paint: { 'line-color': c.freezing, 'line-width': 1.5, 'line-opacity': 0.85, 'line-dasharray': [...dash] } }, beforeId);
    S.map.addLayer({
      id: `${id}-label`, type: 'symbol', source: id,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-size': 12, 'symbol-spacing': 400, 'text-max-angle': 45, 'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
    });
  }
  // The labelled border where the source changes (Dec 5), over the weather, under the map's labels.
  addBorderLayers(S.map, mapTheme(), beforeId);
  // A tap on a line button redraws at once (the switches only remember on or off).
  features.onChange((id) => { if (id === 'freezingLine' || id === 'snowLine') void updateLines(); });
}

// ---------------------------------------------------------------------------
// Zoomed out (below GROUND_BELOW): the model's own 2 m and 10 m values from
// the map files, on the rain's coarse grid, one or two pieces (the 180° line).
// No point-service calls: the map files are read as the rain's are.

const groundInflight = new Map<string, Promise<GridField>>();

/** The zoomed-out temperature and wind step aside. */
function groundOff(): void {
  tempGroundLayer.setFields([]);
  windGroundLayer.setFields([]);
}

/** One model's surface values over its part of the screen, one piece (two across the 180° line). */
interface GroundRead {
  src: PlanSource;
  req: GridRequest;
  /** As read, for the GPU (which keeps only the model's own pixels). */
  field: GridField;
  /** The same with no value outside the model's part of the screen, for the lines, In view and the streaks. */
  own: GridField;
}

/** Each model's surface values over its part of the screen (or of `area`), piece by piece; null when `cachedOnly` and not all in memory. */
async function groundPieces(plan: ViewPlan, vars: SurfaceVariable[], cachedOnly: boolean, area?: Box): Promise<GroundRead[] | null> {
  const b = onScreen(S.map);
  const screen: Box = area ?? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  // Every model's pieces at once: one after another, four models zoomed out took a minute (Dec 5).
  const asks = plan.sources.flatMap((src) => pieceRequests(plan, src, screen, S.map.getZoom()).map((req) => ({ src, req })));
  const settled = await Promise.allSettled(asks.map(({ src, req }) => groundField(src.run, src.step, vars, req, cachedOnly)));
  if (settled.some((r) => r.status === 'fulfilled' && !r.value)) return null;
  // A model whose piece did not come is left out; the others are still drawn (one failing model never blanks the map).
  const ok = asks.flatMap(({ src, req }, i) => { const r = settled[i]!; return r.status === 'fulfilled' && r.value ? [{ src, req, field: r.value }] : []; });
  const lost = [...new Set(asks.filter((_, i) => settled[i]!.status === 'rejected').map(({ src }) => src.id))];
  if (lost.length) console.warn('zoomed out: no map piece from', lost.join(', '));
  if (!ok.length) throw (settled.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason;
  return ok.map(({ src, req, field }) => ({ src, req, field, own: plan.single ? field : ownPart(field, req, plan, src.id) }));
}

async function groundField(r: RunMetadata, t: Date, vars: SurfaceVariable[], req: GridRequest, cachedOnly: boolean): Promise<GridField | null> {
  const key = `${fieldKey(r, t, req.key)}|${vars.join(',')}`;
  const hit = fieldStore.get(key);
  if (hit) return hit;
  if (cachedOnly) return null;
  let p = groundInflight.get(key);
  if (!p) {
    p = fetchSurfaceField(r, t, vars, req).finally(() => groundInflight.delete(key));
    groundInflight.set(key, p);
  }
  const field = await p;
  fieldStore.put(key, field);
  return field;
}

/** A field with no value where the mask names another model (or none). */
function ownPart(f: GridField, req: GridRequest, plan: ViewPlan, id: string): GridField {
  const keep = new Uint8Array(f.nx * f.ny);
  const [w, s, e, n] = f.bbox;
  for (let j = 0; j < f.ny; j++) {
    const lat = s + ((j + 0.5) / f.ny) * (n - s);
    for (let i = 0; i < f.nx; i++) keep[j * f.nx + i] = maskAt(plan.mask, w + ((i + 0.5) / f.nx) * (e - w) + req.shift, lat) === id ? 1 : 0;
  }
  const values = Object.fromEntries(Object.entries(f.values).map(([k, v]) => [k, v ? Float32Array.from(v, (x, i) => (keep[i] ? x : NaN)) : v])) as GridField['values'];
  return { ...f, values };
}

/** Each model's next step's pieces ahead of time, so playing and scrubbing stay smooth. */
function groundAhead(plan: ViewPlan, vars: SurfaceVariable[]): void {
  const i = S.cursor.allSteps.findIndex((s) => s.getTime() === plan.when.getTime());
  const next = S.cursor.allSteps[i + 1];
  if (!next) return;
  const b = onScreen(S.map);
  const screen: Box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  for (const src of plan.sources) {
    const step = nearestStep(src.run.validTimes, next);
    if (!step || step.getTime() === src.step.getTime()) continue;
    for (const req of pieceRequests(plan, src, screen, S.map.getZoom())) void groundField(src.run, step, vars, req, false).catch(() => undefined);
  }
}

const lineVars = (snow: boolean): SurfaceVariable[] => ['temperature_2m', ...(snow ? ['relative_humidity_2m' as const] : [])];
/**
 * What the lines and the layer under them read zoomed out, asked for as one so
 * each model's file is read once for both: the rain layer's rain or snow split
 * needs the humidity, as the snow line does, and feels-like the wind too.
 */
function outVars(): SurfaceVariable[] {
  const feels = S.active === temperature && app.settingsFor(temperature).map === 'feels';
  return [...lineVars(feels || S.active === precipitation || features.get('snowLine')), ...(feels ? ['wind_speed_10m' as const] : [])];
}

const toGround = (f: GridField, shift: number): GroundPiece => ({
  bbox: f.bbox, nx: f.nx, ny: f.ny, shift,
  temp: f.values.temperature_2m ?? new Float32Array(f.nx * f.ny).fill(NaN),
  ...(f.values.relative_humidity_2m ? { rh: f.values.relative_humidity_2m } : {}),
});

/** Drawn where the screen shows it (past the 180° line its box moves by a whole turn), and only where the mask names its model. */
const placed = (g: GroundRead, data: Float32Array): GroundField => {
  const f = shifted({ gridKey: `${g.req.key}|${g.field.label.model}`, bbox: g.field.bbox, nx: g.field.nx, ny: g.field.ny, data }, g.req.shift);
  return g.src.index >= 0 ? { ...f, maskIndex: g.src.index } : f;
};

/** The lines zoomed out, from the model's own 2 m values; In view's temperatures with them. */
function setGroundLine(pieces: GroundPiece[] | null): LineResult | null {
  if (!pieces) { setLine(null); return null; }
  const b = onScreen(S.map);
  const res = groundLines(pieces, [], [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  S.view = { cells: S.active.id === 'temperature' ? res.cells : S.view.cells };
  app.scheduleDetails();
  return res;
}

/**
 * Temperature as each model's own 2 m values: zoomed out (Weather rule 2),
 * and at every zoom for a model without height data picked by hand (ECMWF
 * IFS: "no terrain detail", Dec 5).
 */
async function temperatureOut(when: Date, view: Box, mine: number, cachedOnly: boolean) {
  const plan = viewPlan(temperature, when, view, false);
  tempLayer.setProfiles(null);
  showPlan(plan);
  if (!plan.sources.length) { tempGroundLayer.setFields([]); setLine(null); return; }
  const feels = app.settingsFor(temperature).map === 'feels';
  const vars = outVars();
  const got = await groundPieces(plan, vars, cachedOnly);
  if (mine !== fillSeq || S.active.id !== 'temperature') return;
  if (!got) return; // mid-drag with nothing in memory: keep the picture; the release fetches
  tempGroundLayer.choice = feels;
  tempGroundLayer.setFields(got.map((g) => {
    const f = g.field;
    const temp = f.values.temperature_2m, rh = f.values.relative_humidity_2m, wind10 = f.values.wind_speed_10m;
    const data = new Float32Array(f.nx * f.ny * 4);
    for (let i = 0; i < f.nx * f.ny; i++) {
      const t2 = temp?.[i] ?? NaN;
      data[i * 4] = t2;
      data[i * 4 + 1] = wind10?.[i] ?? 0;
      data[i * 4 + 2] = rh && Number.isFinite(rh[i]!) ? dewPoint(t2, rh[i]!) : -50;
    }
    return placed(g, data);
  }), plan.single ? null : plan.mask);
  setGroundLine(got.map((g) => toGround(g.own, g.req.shift)));
  fillCame(plan.sources[0]!.run);
  document.body.dataset.fill = 'ready';
  groundAhead(plan, vars);
}

const WIND_OUT: SurfaceVariable[] = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];

/** Wind as each model's own 10 m wind: zoomed out, and for a model without height data picked by hand. */
async function windOut(when: Date, view: Box, mine: number, cachedOnly: boolean) {
  const plan = viewPlan(wind, when, view, false);
  windLayer.setProfiles(null);
  showPlan(plan);
  if (!plan.sources.length) { windGroundLayer.setFields([]); return; }
  const got = await groundPieces(plan, WIND_OUT, cachedOnly);
  if (mine !== fillSeq || S.active.id !== 'wind') return;
  if (!got) return;
  windGroundLayer.choice = app.settingsFor(wind).map === 'gusts';
  windGroundLayer.setFields(got.map((g) => {
    const f = g.field;
    const sp = f.values.wind_speed_10m, gu = f.values.wind_gusts_10m;
    const data = new Float32Array(f.nx * f.ny * 4);
    for (let i = 0; i < f.nx * f.ny; i++) { data[i * 4] = sp?.[i] ?? NaN; data[i * 4 + 1] = gu?.[i] ?? sp?.[i] ?? NaN; }
    return placed(g, data);
  }), plan.single ? null : plan.mask);
  fillCame(plan.sources[0]!.run);
  document.body.dataset.fill = 'ready';
  if (!cachedOnly) {
    // In view (gust and direction on screen), and the wind for the 3D streaks.
    const b = onScreen(S.map);
    const cells: ViewSample['cells'] = [];
    for (const { own: f, req } of got) {
      const sp = f.values.wind_speed_10m, gu = f.values.wind_gusts_10m, dir = f.values.wind_direction_10m;
      const stride = Math.max(1, Math.ceil(Math.sqrt((f.nx * f.ny) / 10_000)));
      for (let j = 0; j < f.ny; j += stride) {
        const lat = f.bbox[1] + ((j + 0.5) / f.ny) * (f.bbox[3] - f.bbox[1]);
        if (lat < b.getSouth() || lat > b.getNorth()) continue;
        for (let k = 0; k < f.nx; k += stride) {
          const lon = f.bbox[0] + ((k + 0.5) / f.nx) * (f.bbox[2] - f.bbox[0]);
          if (lon + req.shift < b.getWest() || lon + req.shift > b.getEast()) continue;
          const i = j * f.nx + k, s10 = sp?.[i] ?? NaN;
          if (Number.isFinite(s10)) cells.push({ lon, lat, value: gustAt(s10, s10, gu?.[i] ?? NaN), second: dir?.[i] ?? 0 });
        }
      }
    }
    S.view = { cells };
    app.scheduleDetails();
    if (windListeners.size) {
      const mw = groundWind(got.map((g) => ({ field: g.own, req: g.req })));
      if (mw) for (const fn of windListeners) fn(mw);
    }
  }
  groundAhead(plan, WIND_OUT);
}

/** The 10 m wind for the 3D streaks, on a 48 × 48 grid of map positions over the screen, each from its own cell (and its own model). */
function groundWind(got: { field: GridField; req: GridRequest }[], size = 48): MercatorWind | null {
  const view = marginView();
  if (!view) return null;
  const mx = (lon: number) => (lon + 180) / 360;
  const my = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  const x0 = mx(view[0]), x1 = mx(view[2]), y0 = my(view[3]), y1 = my(view[1]);
  const u = new Float32Array(size * size), v = new Float32Array(size * size);
  let su = 0, sv = 0, ss = 0, n = 0;
  for (let r = 0; r < size; r++) {
    const y = y0 + (r / (size - 1)) * (y1 - y0);
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
    for (let c = 0; c < size; c++) {
      const lon = (x0 + (c / (size - 1)) * (x1 - x0)) * 360 - 180;
      for (const { field: f, req } of got) {
        const [w, s, e, nn] = f.bbox;
        const i = Math.floor(((lon - req.shift - w) / (e - w)) * f.nx), j = Math.floor(((lat - s) / (nn - s)) * f.ny);
        if (i < 0 || j < 0 || i >= f.nx || j >= f.ny) continue;
        const sp = f.values.wind_speed_10m?.[j * f.nx + i] ?? NaN, d = f.values.wind_direction_10m?.[j * f.nx + i] ?? NaN;
        // No value here: another model's part of the screen, whose piece may follow.
        if (!Number.isFinite(sp) || !Number.isFinite(d)) continue;
        const a = (d * Math.PI) / 180;
        u[r * size + c] = -sp * Math.sin(a);
        v[r * size + c] = -sp * Math.cos(a);
        su += u[r * size + c]!; sv += v[r * size + c]!; ss += sp; n++;
        break;
      }
    }
  }
  if (!n) return null;
  return { x0, y0, x1, y1, cols: size, rows: size, u, v, meanKmh: ss / n, meanFromDeg: ((Math.atan2(-su, -sv) * 180) / Math.PI + 360) % 360 };
}

/** Rain or snow zoomed out: the share and the lines from each model's own 2 m temperature and humidity (the same wet-bulb rule). */
async function precipLineOut(plan: ViewPlan, mine: number, cachedOnly: boolean) {
  const vars = outVars();
  const got = await groundPieces(plan, vars, cachedOnly).catch((err: unknown) => { console.error(err); return null; });
  if (mine !== fillSeq || S.active.id !== 'precipitation') return;
  if (!got) { if (!cachedOnly) { setLine(null); precipLayer.setShare(null); } return; }
  const res = setGroundLine(got.map((g) => toGround(g.own, g.req.shift)));
  precipLayer.setShare(res?.share ?? null);
  if (res?.share) typeInView(res.share);
  groundAhead(plan, vars);
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const updateFills = (moving = false): Promise<void> => {
  const lines = moving ? undefined : updateLines();
  // The layers with a part of the app of their own say when they are drawn.
  const drawing: Promise<unknown>[] = [];
  const fill = stopwatch.wait('Weather on the map: one update, start to end', updateFillsUntimed(moving, drawing));
  latest = fill.then(() => Promise.allSettled(drawing)).then(async () => {
    // Then what follows the colours: rain or snow, and the 0 °C and snow lines.
    await Promise.race([Promise.allSettled([split, lines]), atMost(FOLLOW_WAIT)]);
  });
  return fill;
};
export const packLattice = stopwatch.timed('Temperature: pack for the graphics chip', packLatticeUntimed);
