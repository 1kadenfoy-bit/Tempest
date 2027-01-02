// Tempest: the shell (map, top bar, pin, thumb buttons, sheet, panels) with
// one condition layer at a time filling its slots (layers/contract.ts). One
// time cursor drives the map, the chart, the summary and the readout together.
//
// This file only starts the app, in order, and keeps the few calls that touch
// every part (the active layer, a layer's settings, the readout, units and
// theme, the map's stacking order). Each part lives in its section's folder
// and shares state through app/state.ts. A shared file
// (docs/sections/README.md).
import './shell/shell.css';
import { S, app, $ } from './state';
import { MemoryStore } from '../core/store/memory-store';
import { TimeCursor } from '../core/time/cursor';
import type { PointSeries } from '../core/vocabulary';
import { drapeSeparator } from '../render/grid-gl/terrain-drape';
import type { LayerSlots, PinData } from '../layers/contract';
import * as precip from '../layers/precipitation';
import { map as mapLayer } from '../layers/map';
import { precipitation } from '../layers/precipitation';
import { temperature } from '../layers/temperature';
import { wind } from '../layers/wind';
import { avalanche, setAvalancheCursor } from '../layers/avalanche';
import { dayStart } from '../core/time/window';
import { setAvalanchePin } from '../core/avalanche/danger';
import { setPinFacing } from '../core/avalanche/treeline';
import { facingAt } from './avalanche/facing';
import { airQuality } from '../layers/air-quality';
import { sun } from '../layers/sun';
import { routes as routesLayer } from '../layers/routes';
import { setupRoutes } from './routes/routes';
import { zoneAt } from '../core/geo/zone';
import { formatElevation, onTimeZoneChange, setTimeZone } from '../core/units/format';
import { startRecordedWeather } from './data/recorded';
import { ProfileSource } from './data/profile-source';
import { savedOnlyActive } from './data/connection';
import { handOutside, leaveSeries, loadPinGround, pinGroundNow, loadRun, loadSeries, mapTime, pastMoved, rebuildTimeline, runFor, seriesRetry, viewSettled } from './data/forecast';
import { loadPinSky } from './data/pin-sky';
import { MODELS as MODEL_SPECS, modelForMapModel, type ModelId } from '../adapters/openmeteo-maps/models';
import { clearBorder } from './map/source-border';
import { autoChain, chainAt } from './data/catalogue';
import { loadBasemap } from './map/basemap-router';
import { leaveView, leftTime } from './map/last-view';
import { watchDrawing } from './map/lost-graphics';
import { savingNow } from './offline/saved-areas';
import { addTerrain } from './map/terrain';
import { L } from './map/layer-ids';
import { setupTrees3d } from './map/trees-3d';
import { groundSnow, SNOW, SNOW_EDGE_M } from './map/snow';
import { groundCover } from './map/landscape';
import { mapSettings, wavesInLook } from './map/map-settings';
import { leanAt, setupThreeD, threeDHere } from './map/three-d';
import { setupPeaks } from './map/peaks';
import { applyTerrainPrefs, applyThreeD, createMap, fitPadding, lookAt, openView, recolourMap, setupMapControls, showMapFor, startZoom } from './map/setup';
import { addRadarLayer, radar, showRadarFrame, radarPinData, loadRadarFrames, scheduleRadarPin, setFrameSteps } from './radar/frames';
import { weatherAt } from './weather/at-place';
import { addFreezingLineLayers, drawHeldStep, onDrawnWeather, onForecastWind, precipLayer, recolourFills, scheduleFills, setupFills, stepShown, tempGroundLayer, tempLayer, updateFills, warmLayers, windGroundLayer, windLayer } from './weather/fills';
import { drawSavedOutlines, recolourSavedOutlines, registerSavedAreas, setSavedOnly } from './offline/wiring';
import { el } from './shell/dom';
import { hydrateIcons, icons } from './shell/icons';
import { applyInsetOverride } from './shell/insets';
import { namedPlaceAt } from './map/places';
import { setupSki } from './map/ski';
import { createPin, nameNear, pinLabel, type PinState } from './shell/pin';
import { loadPrefs, savePrefs } from './shell/prefs';
import { setupScrubber } from './shell/scrubber';
import { setupSheet, type SheetState } from './shell/sheet';
import { closePanel } from './shell/panel';
import { setupPages } from './shell/pages';
import { setupViewport } from './shell/viewport';
import { setupBack } from './shell/back';
import { renderLegend, renderRunAge, setupTopBar, showLayer, syncAtesThumb, syncCloudsThumb, syncMapSwitch } from './shell/top-bar';
import { renderDetails, scheduleDetails } from './shell/details';
import { mapTheme, mapThemeChanged } from './map/map-theme';
import { startAppSettings } from './settings/app-settings';
import { alertsAt, alertsSummary } from './alerts/alerts';
import { setupSearch } from './search/search';
import { setupStations } from './stations/stations';
import { setupCameras } from './cameras/cameras';
import { setupAvalanche } from './avalanche/avalanche';
import { setupAir } from './air/air';
import { setupSun } from './sun/sun';
import { sunState, uvAtHeight } from '../core/sun/state';
import { setupSnow } from './snow/snow';
import { snowWeather } from './snow/around';
import { groundNear } from './map/elevation';
import { snow } from '../layers/snow';
import { setupTide } from './tide/tide';
import { tide } from '../layers/tide';
import { setupWaves } from './waves/waves';
import { waves } from '../layers/waves';
import { setupRivers } from './rivers/rivers';
import { rivers } from '../layers/rivers';
import { setupClouds } from './clouds/clouds';
import { clouds } from '../layers/clouds';
import { isSide } from '../core/clouds/slice';
import { keepAppCopy } from './offline/app-copy';
import { setupSaveEngine } from './offline/engine-setup';
import { setupEffects, type Effects } from './effects';
import { features } from './shell/feature-switches';
import { loadSummarySeries, refreshSummary, summaryOn, summaryWants, tripWaiting, tripWeather, weatherAtPlace } from './summary/wiring';
import { bandAtHeight, bandHeightsFor } from '../core/avalanche/slopes';
import { bandName, bulletinAt, DANGER_COLOURS, dayAt, historyAt, LEVELS, plainName } from '../core/avalanche/danger';
import { stopwatch } from '../core/perf/stopwatch';
import { updateFallbackRoute } from './routes/default-route';
import { madeUpLine } from './routes/made-up-line';
import { routeInUse } from '../core/routes/weather';
import { setSummaryCursor, summaryLayer } from './summary/layer';
import { keptRecording } from './perf/recording-kept';
import { cutOffCheck } from './perf/check-kept';
import { takeLink, tester } from './feedback/tester';

// The ?perf test mode (Performance section): loaded only with ?perf in the address.
if (new URLSearchParams(location.search).has('perf')) void import('./perf').then((m) => m.startPerf(S));
// A performance recording left on (Settings, Performance): it goes on, so opening the app is recorded too.
else if (keptRecording()?.on) void import('./perf/recorder').then((m) => m.resumeRecording(S));

// Recorded weather (dev server, ?weather=recorded): before anything asks for data.
await startRecordedWeather(location.search, document.baseURI);

// An automatic check that a crash cut off: the choices it had changed go back before they are read.
const cutOff = cutOffCheck();
// The temporary tester feedback (app/feedback): a private link turns it on.
takeLink();
S.prefs = loadPrefs();
// App settings: units and theme apply before anything draws; the hooks redraw
// what CSS cannot reach (called only on a change).
S.settings = startAppSettings(S.prefs, {
  savePrefs: () => savePrefs(S.prefs),
  onUnits: () => redrawForUnits(),
  onTheme: () => recolourForTheme(),
  onSavedOnly: (on) => setSavedOnly(on),
  basemapAttribution: () => String(S.basemap.source.attribution ?? ''),
});
applyInsetOverride(document, location.search);
setupViewport(document);
setupBack(document);
hydrateIcons(document);

// The shared state starts empty; the parts fill it as data arrives.
Object.assign(S, {
  mapReady: false,
  sheet: null,
  runs: {},
  profileRuns: {},
  timeline: { segments: [], steps: [], seams: [], missing: [] },
  pinTimeline: { segments: [], steps: [], seams: [], missing: [] },
  // Auto by area (task 6): BC's chain until the map first comes to rest.
  viewChain: autoChain(),
  pinPlace: '',
  run: null,
  pastSteps: [],
  series: null,
  usingSaved: false,
  observed: undefined,
  pinGround: { key: '', values: null },
  pinSky: undefined,
  store: new MemoryStore<PointSeries>(32),
  savedAreas: [],
  savedParts: [],
  view: { cells: [] },
});

S.basemap = await loadBasemap(document.baseURI);
// Saved areas: their base map files are read first, inside their boxes.
await registerSavedAreas();
// The condition layers that work, in menu order. One is shown at a time.
// Routes is the Find and Trips pages; Map is the ground alone, without weather.
// Summary last: everything at the pin, in place of press-and-hold (Kaden, Dec 15 2026, Round 9).
const LAYERS: LayerSlots[] = [routesLayer, mapLayer, precipitation, temperature, wind, snow, radar, clouds, avalanche, airQuality, sun, tide, waves, rivers];
LAYERS.push(summaryLayer({ layers: () => LAYERS, settingsFor: (l) => settingsFor(l) }));
/** The layer a saved choice names: one of the Layers window's, as the app opens on the map. */
const savedLayer = (id: string) => LAYERS.find((l) => l.id === id && !l.ownCard) ?? precipitation;
showMapFor(savedLayer(S.prefs.layer));
S.map = createMap();

// The phone took the map's drawing away: the app loads itself again and comes back where it was.
watchDrawing(S.map, {
  saving: savingNow,
  away: () => S.active?.ownCard === true,
  leave: () => leaveView(S.map, S.pin?.get() ?? null, S.cursor?.time ?? null),
});

// Weather stations: an overlay over every layer (map panel), online only.
S.stations = setupStations(S.map, {
  enabled: S.prefs.stations,
  reading: savedLayer(S.prefs.layer).stationReading ?? null,
  // Read only on a tap, after the pin exists.
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  savedOnly: () => savedOnlyActive(),
  // The Tides layer's own tags leave the gauges' places free.
  onShown: () => S.tide?.gaugesShown(),
});

// Cameras: another overlay over every layer (map panel), online only.
S.cameras = setupCameras(S.map, {
  enabled: S.prefs.cameras,
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  savedOnly: () => savedOnlyActive(),
});

// One time cursor for the whole app, and the scrubber that shows it.
S.cursor = new TimeCursor();
if (leftTime) {
  // The app loaded itself again: the time it showed, once the forecast's hours reach it.
  const stop = S.cursor.subscribe((c) => { if (c.last && c.last >= leftTime!) { stop(); c.setTime(leftTime!); } });
}
S.scrubber = setupScrubber(S.cursor, S.prefs.windowHours, (h) => { S.prefs.windowHours = h; savePrefs(S.prefs); scheduleDetails(); }, () => stepShown());
/** The clock has gone on: a time bar standing at now goes with it, and the words beside the time are read again. */
const clockWentOn = () => { if (!S.cursor.follow()) S.scrubber.refresh(); };
setInterval(() => { if (document.visibilityState === 'visible') clockWentOn(); }, 30_000);
// The air quality layer's fill, pin values, AQHI and fires (online only; fires kept on the phone).
S.air = setupAir(S.map, {
  theme: () => mapTheme(),
  settings: () => settingsFor(airQuality),
  sourceId: () => S.prefs.layerModels[airQuality.id] ?? 'auto',
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  onSteps: () => { if (S.active.id === airQuality.id) rebuildTimeline(); },
  onData: () => { if (S.active.id === airQuality.id) { renderReadout(); renderRunAge(); renderLegend(); S.scrubber.refresh(); } refreshSummary(); },
});
// The Sun layer's UV fill and the pin's UV (online only); its sun and moon times need nothing.
S.sun = setupSun(S.map, {
  settings: () => settingsFor(sun),
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  onData: () => { if (S.active === sun) { renderReadout(); renderRunAge(); S.scrubber.refresh(); } refreshSummary(); },
});

// The Snow layer: the snow lying now, the map's colours and what the pin needs (online only).
S.snow = setupSnow(S.map, {
  settings: () => settingsFor(snow),
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng, elevation: pinHeight() } : null; },
  pinData,
  barHours: () => S.scrubber.binHours,
  weather: snowWeather,
  ground: (lon, lat) => groundNear(lon, lat, MODEL_SPECS[(S.pinTimeline.segments[0]?.model ?? 'hrdps') as ModelId].gridKm),
  onData: () => { if (S.active === snow) { renderReadout(); S.scrubber.refresh(); } refreshSummary(); },
  onDrawn: () => peaks.weather(),
  tagsChanged: () => peaks.again(),
});

// The Tides layer: heights from the tide stations, the sea's forecast, the river gauges and the currents.
let syncWater: Effects['setWater'] = () => {};
S.tide = setupTide(S.map, {
  settings: () => settingsFor(tide),
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng, elevation: pinHeight() } : null; },
  onData: () => { if (S.active === tide) { renderReadout(); renderRunAge(); S.scrubber.refresh(); } refreshSummary(); },
  onSteps: () => { if (S.active === tide) rebuildTimeline(); },
  onFlow: (w, wet) => syncWater(w, wet),
  pick: (p) => { S.pin.set({ ...p, kind: 'dropped' }); rememberPin(p); },
});

// The Waves layer: the wave models where they reach, and the forecast's wind over the other lakes and inlets.
S.waves = setupWaves(S.map, {
  settings: () => settingsFor(waves),
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  windRuns: (lat, lon) => chainAt(lon, lat).flatMap((m) => runFor(m, false) ?? []),
  onData: () => { if (S.active === waves) { renderReadout(); renderRunAge(); S.scrubber.refresh(); } refreshSummary(); },
  onSteps: () => { if (S.active === waves) rebuildTimeline(); },
});

// The Rivers layer, and the river gauges over any layer (map options): online only.
S.rivers = setupRivers(S.map, {
  settings: () => settingsFor(rivers),
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng } : null; },
  gaugesOn: S.prefs.gauges,
  onData: () => { if (S.active === rivers) { renderReadout(); renderRunAge(); S.scrubber.refresh(); renderDetails(); } refreshSummary(); },
  onSteps: () => { if (S.active === rivers) rebuildTimeline(); },
  pick: (p) => { S.pin.set({ ...p, kind: 'dropped' }); rememberPin(p); if (S.active !== rivers) setActive(rivers); },
});

// The forecast's clouds: their own layer, and the map panel's switch over any other (Kaden, Dec 22 2026). Online only.
let cloudsSaid = '';
S.clouds = setupClouds(S.map, {
  pin: () => { const p = S.pin?.get(); return p ? { lat: p.lat, lon: p.lng, elevation: pinHeight() } : null; },
  timeline: () => S.timeline,
  pinTimeline: () => S.pinTimeline,
  run: (m) => runFor(m as ModelId, true),
  mapTime,
  theme: () => mapTheme(),
  side: () => { const v = settingsFor(clouds).side; return isSide(v) ? v : 'ew'; },
  waiting: (text) => {
    if (text) { cloudsSaid = text; S.scrubber.setStatus(text); } else if (cloudsSaid && S.scrubber.status === cloudsSaid) S.scrubber.setStatus('');
  },
  onData: () => { if (S.active === clouds) { renderReadout(); S.scrubber.refresh(); } },
});

// The app still opens on precipitation.
S.layers = LAYERS;
S.active = savedLayer(S.prefs.layer);
showMapFor(S.active);
// The Map panel's switch for the waves on the water, on any layer.
let wavesWere = wavesInLook();
mapSettings.onChange(() => { if (wavesInLook() !== wavesWere) { wavesWere = !wavesWere; void updateFills(); } });
/** The Wind animation is on while the Wind layer is shown (Kaden, Nov 27), and only there: it has no button (Dec 22). */
function holdWindAnimation() { features.hold('wind', S.active.id === 'wind' ? true : null); }
holdWindAnimation();
/** The 3D wind streaks shown or not, from the layer (set once the map has loaded). */
let syncStreaks = () => {};
S.profiles = new ProfileSource(() => S.savedParts, () => S.usingSaved, (run) => {
  const spec = modelForMapModel(run.model);
  return spec && S.runs[spec.id];
});
setupSaveEngine();

// The calls the parts make on each other (app/state.ts).
Object.assign(app, {
  settingsFor, setLayerSetting, setActive, pinData, pinHeight, seriesIndex, renderReadout, rememberPin,
  showLayer, renderLegend, renderRunAge,
  scheduleDetails, renderDetails,
  refreshSummary, loadSummarySeries, summaryOn, summaryWants,
  rebuildTimeline, loadRun, loadSeries, loadPinGround,
  updateFills, warmLayers,
  loadRadarFrames, scheduleRadarPin, setFrameSteps,
});

/** A layer's settings: its defaults, overlaid with what was chosen (remembered between sessions). */
function settingsFor(l: LayerSlots): Record<string, string | boolean> {
  const saved = S.prefs.layerSettings[l.id] ?? {};
  return Object.fromEntries(l.settings.map((x) => [x.key, saved[x.key] ?? x.default]));
}

/** The height the weather is read at: the pin's ground. */
function pinHeight(): number | null {
  return S.pin?.get()?.elevation ?? null;
}

function pinData(): PinData {
  return { series: S.series, elevation: pinHeight(), observed: S.observed, ground: pinGroundNow(), radar: radarPinData(), sky: S.pinSky };
}

// The route the charts make up from the pin, where no trip is picked.
const madeUp = madeUpLine(S.map);
showLayer();

/** The route the "Along the route" chart reads with no trip picked, drawn on the map with the layers that have that chart. */
function drawMadeUpLine() {
  const r = routeInUse();
  madeUp.show(S.active.along && r?.fallback ? r : null);
}

function renderReadout() { stopwatch.time('Card: write the values', writeReadout); }
function writeReadout() {
  // The avalanche layer needs no model run: until the time line is built, it reads now.
  setAvalancheCursor(S.cursor.time ?? new Date());
  // The time dragged back before today: the past bulletins, as issued.
  if (S.active.id === 'avalanche' && S.cursor.time && S.cursor.time.getTime() < dayStart(new Date()).getTime()) S.avy?.history();
  setSummaryCursor(S.cursor.time ?? null);
  // The route the "Along the route" charts read when none is picked: peak ← pin → valley floor.
  const pinNow = S.pin?.get();
  drawMadeUpLine();
  void updateFallbackRoute(pinNow ? { lng: pinNow.lng, lat: pinNow.lat, elevation: pinNow.elevation } : null, S.cursor.time ?? new Date(), () => { drawMadeUpLine(); scheduleDetails(); });
  S.air.setCursor(S.cursor.time ?? null);
  S.sun.setCursor(S.cursor.time ?? null);
  S.clouds.setCursor(S.cursor.time ?? null);
  if (S.active === snow) S.snow.setCursor(S.cursor.time ?? null);
  if (S.active === tide) S.tide.setCursor(S.cursor.time ?? null);
  if (S.active === waves) S.waves.setCursor(S.cursor.time ?? null);
  if (S.active === rivers) S.rivers.setCursor(S.cursor.time ?? null);
  const i = seriesIndex();
  const r = S.active.readout(pinData(), i, settingsFor(S.active));
  // A model picked by hand that does not reach the pin: said so, never a value borrowed from another model (Dec 5).
  const p = S.pin.get();
  const outside = p && !S.active.frames && !S.active.mapOnly && !S.active.ownData ? handOutside(S.active, p.lng, p.lat) : null;
  // No longer asked for (the service refused, Data rule 1): no spinning wheel; the time line says why.
  if (p) renderPlaceLine(p);
  S.pin.setReadout(outside ? { value: `Outside ${MODEL_SPECS[outside].label}` } : seriesRetry.stopped && !S.series && r.value === '…' ? { value: '' } : r);
  // The run the readout and chart read at the cursor, for tests (e2e/new-run.spec.ts: never two runs at once).
  const t = S.cursor.time?.getTime();
  const seg = t === undefined ? undefined : S.series?.segments?.find((x) => x.kind === 'forecast' && x.from.getTime() <= t && t <= x.to.getTime());
  document.body.dataset.seriesRun = seg ? `${seg.model}@${seg.run.toISOString()}` : '';
  scheduleDetails();
}

/** The card's own words for the place: its name on one line, the height its weather is read at in front of the time. */
function renderPlaceLine(p: PinState) {
  const label = pinLabel(p).long, height = pinHeight();
  $('place-text').replaceChildren(el('span', 'place-name', label), ...(height === null ? [] : [el('span', 'place-dot', ' · '), el('span', 'place-height', formatElevation(height))]));
  $('place-line').setAttribute('aria-label', `Centre the map on ${label}`);
}

/** Index into the pin's series for the cursor's step. */
function seriesIndex(): number {
  const t = S.cursor.time;
  if (!S.series || !t) return -1;
  return S.series.times.findIndex((s) => s.getTime() === t.getTime());
}

// The weather fills.
setupFills();
S.threeD = setupThreeD(S.map, document.querySelector<HTMLElement>('.topbar')!, () => mapTheme());
// The avalanche layer's regions, report pins and panels (online only).
S.avy = setupAvalanche(S.map, {
  theme: () => mapTheme(),
  settings: () => settingsFor(avalanche),
  onData: () => { renderReadout(); renderRunAge(); S.scrubber.refresh(); refreshSummary(); },
  onLegend: () => { if (S.active.id === 'avalanche') renderLegend(); },
  // A tapped region's forecast fills the card, which stays where it is (Kaden, Dec 15 2026).
  onRegion: () => { renderDetails(); },
});
// The top bar's buttons and menus, and the avalanche terrain ratings' quick switch.
setupTopBar();

S.cursor.subscribe(() => {
  renderReadout();
  renderRunAge();
  // A layer of ready pictures shows the new one at once; the rest of the map's weather waits until the time rests,
  // so nothing else is worked out between the frames of a movie.
  if (S.mapReady && S.active.frames) showRadarFrame();
  scheduleFills(S.active.frames ? 900 : 60);
  drawHeldStep();
  scheduleDetails();
  scheduleRadarPin();
});

setInterval(() => { if (document.visibilityState === 'visible') renderRunAge(); }, 60_000);
// A new run can land while the app stays open: look every 10 minutes while it is on screen.
// Also on a saved area when no signal sent the app there (not "saved data only"):
// the signal can come back without the phone saying so (Nov 28).
setInterval(() => { if (document.visibilityState === 'visible' && !savedOnlyActive()) void loadRun(); }, 10 * 60_000);
// Radar: ECCC adds a frame every 6 minutes; ask again once one is due, while it is on screen.
setInterval(() => { if (document.visibilityState === 'visible' && S.active.frames) { void loadRadarFrames(); renderRunAge(); S.scrubber.refresh(); } }, 60_000);
addEventListener('online', () => void loadRadarFrames(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { clockWentOn(); renderRunAge(); void loadRun(); } });

// Pin
let lastPlace = '';
let seriesTimer = 0;
/** When the pin last went somewhere new (performance.now). */
let lastMoved = -Infinity;
// The clock follows the place (Interface rule 35): the pin's zone sets how every time is shown.
// A new zone changes the words of the time bar, the cards and the summary, so they are drawn again.
onTimeZoneChange(() => { renderReadout(); S.scrubber.refresh(); scheduleDetails(); refreshSummary(); });
const renderPlace = (p: PinState) => {
  const zone = zoneAt(p.lat, p.lng);
  if (zone) setTimeZone(zone);
  setAvalanchePin(p.lng, p.lat);
  document.body.dataset.pin = p.elevation === null ? 'pending' : 'ready';
  const where = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  if (where !== lastPlace) leaveSeries(p.lat, p.lng);
  // Temperature is read at the pin's ground height: refresh once it is known.
  renderReadout();
  S.scrubber.refresh();
  refreshSummary();
  // The pin's water needs its height too, which comes a moment later.
  S.tide.pinMoved();
  S.waves.pinMoved();
  S.rivers.pinMoved();
  // A new place: fetch its series, at once for a single tap, once the pin settles for several in a row.
  if (where !== lastPlace) {
    lastPlace = where;
    peaks.again();
    alertsAt(p.lat, p.lng);
    pastMoved();
    S.avy?.pinMoved();
    S.air.pinMoved();
    S.sun.pinMoved();
    S.snow.pinMoved();
    S.clouds.pinMoved();
    // The avalanche band at the pin depends on which way its slope faces.
    void facingAt(p.lng, p.lat).then((f) => { setPinFacing(p.lng, p.lat, f); renderReadout(); scheduleDetails(); });
    scheduleRadarPin();
    clearTimeout(seriesTimer);
    seriesTimer = window.setTimeout(() => void loadSeries(), performance.now() - lastMoved < 1_000 ? 250 : 0);
    lastMoved = performance.now();
  }
};
S.pin = createPin(S.map, renderPlace);

// The peaks in view, each with its own value.
const peaks = setupPeaks(S.map, {
  value: (p) => { const w = S.active.tag && (S.active === snow ? S.snow.at(p.lng, p.lat, p.height) : weatherAt(p.lng, p.lat, p.height)); return w ? S.active.tag!(w, settingsFor(S.active)) : null; },
  pin: () => S.pin.get(),
  keepClear: () => ski.names(),
  pick: (p) => { S.pin.set({ ...p, kind: 'dropped' }); rememberPin(p); },
  first: () => S.snow.cornices.label(),
});
onDrawnWeather(() => peaks.weather());
function rememberPin(p: { lng: number; lat: number; name: string | null }) {
  S.prefs.lastPin = { lng: p.lng, lat: p.lat, label: p.name ?? '' };
  savePrefs(S.prefs);
}

// The hikes and trips: the Find and Trips pages, and a trip's page (app/routes).
const routesPart = setupRoutes({
  map: S.map, cursor: S.cursor, card: $('layer-card'), more: $('layer-card-more'),
  active: () => S.active === routesLayer,
  onPage: (page, at) => {
    // Trips is a page of its own; a drawing leaves the map free; the rest start as a card over the map.
    if (page === 'trips') S.sheet?.allow(['up'], 'up');
    else if (page === 'draw') S.sheet?.allow(['collapsed', 'tucked'], 'collapsed');
    else S.sheet?.allow(['tucked', 'collapsed', 'up'], at ?? (page === 'trip' ? 'up' : 'collapsed'));
    if (page !== 'map') fitPadding();
  },
  sheet: () => S.sheet?.get() ?? 'collapsed',
  onCardSize: () => fitPadding(),
  lookAt,
  goTo: (to) => pages.go(to),
  // The map to see a trip on is one with weather: the last weather layer, not the plain map Find was opened from.
  toWeather: () => { if (shownLayer.mapOnly) shownLayer = lastWeather; pages.go('map'); },
  // Which stops a trip's page marks, switched on the page itself; remembered with the layer's settings.
  points: () => S.prefs.layerSettings[routesLayer.id] ?? {},
  setPoints: (on) => { S.prefs.layerSettings[routesLayer.id] = { ...(S.prefs.layerSettings[routesLayer.id] ?? {}), ...on }; savePrefs(S.prefs); },
  pinTo: (p) => {
    const now = S.pin.get();
    if (now && now.lng === p.lng && now.lat === p.lat) return;
    S.pin.set({ ...p, kind: 'dropped' });
    rememberPin(p);
  },
  weather: tripWeather,
  waiting: tripWaiting,
  weatherAt: weatherAtPlace,
  danger: (lng, lat) => {
    const here = bulletinAt(lng, lat), b = here?.bulletin;
    if (!b) return null;
    const heights = bandHeightsFor(b, lat, lng), past = historyAt(lng, lat, b);
    return {
      at: (z, t) => {
        const day = dayAt(b, t, past);
        const r = day.kind === 'day' ? day.day.ratings[bandAtHeight(heights, z)] : day.kind === 'seasonal' ? day.rating : null;
        return r ? { words: plainName(r), colour: DANGER_COLOURS[r.value], level: LEVELS[r.value] ?? null } : null;
      },
      note: (z) => `${bandName(b, bandAtHeight(heights, z))}, ${b.owner}`,
    };
  },
  uv: { read: () => void S.sun.forSummary(), at: (t, height) => uvAtHeight(sunState(), t, height) },
  alerts: () => { const a = alertsSummary(); return a.count ? a.text : null; },
});
app.routesRedraw = () => routesPart.dataCame();
onTimeZoneChange(() => routesPart.redraw());

/** The layer the map shows, the last one with weather, and where the map was when it was left. */
let shownLayer: LayerSlots = S.active;
let lastWeather: LayerSlots = S.active.mapOnly ? precipitation : S.active;
let mapView: { center: [number, number]; zoom: number; bearing: number; pitch: number; pin: string } | null = null;
const pinSpot = () => { const p = S.pin.get(); return p ? `${p.lng},${p.lat}` : ''; };
const pages = setupPages((to, from) => {
  closePanel();
  if (to === 'map') {
    if (from === 'map') { S.sheet?.set('collapsed'); return; }
    setActive(shownLayer);
    routesPart.leave();
    fitPadding();
    // Back where the map was, or at the pin where a trip has moved it.
    const p = S.pin.get();
    if (mapView && mapView.pin === pinSpot()) S.map.easeTo({ center: mapView.center, zoom: mapView.zoom, bearing: mapView.bearing, pitch: mapView.pitch, duration: 700 });
    else if (p) S.map.easeTo({ center: [p.lng, p.lat], zoom: startZoom(), bearing: 0, pitch: threeDHere() ? leanAt(startZoom()) : 0, duration: 900 });
    return;
  }
  if (from === 'map') {
    shownLayer = S.active;
    const c = S.map.getCenter();
    mapView = { center: [c.lng, c.lat], zoom: S.map.getZoom(), bearing: S.map.getBearing(), pitch: S.map.getPitch(), pin: pinSpot() };
    setActive(routesLayer);
  }
  routesPart.open(to);
});

// Ski resorts: runs, lifts and their panels (app/map/ski.ts).
const ski = setupSki(S.map, () => peaks.again());

// The locate button, the place line and the map panel (app/map).
setupMapControls();

let taps = 0;
S.map.on('click', (e) => {
  // While an area is chosen for saving, a finger on the map traces it: no pin moves.
  if (document.body.dataset.saving === 'true') return;
  // Find and Trips: a hike's pin, a trail, a drawn point. A trip's own pin far out on the map too.
  if (routesPart.tapped(e.point, e.originalEvent.target)) return;
  // A tap on a weather station opens it; the pin stays.
  if (S.stations.hit(e.originalEvent.target) || S.rivers.hit(e.originalEvent.target)) return;
  // Snow: a tap on a cornice's label opens its card; the pin stays.
  if (S.snow.cornices.hit(e.originalEvent.target)) return;
  // A tap on a peak's tag puts the pin on it.
  if (peaks.hit(e.originalEvent.target)) return;
  // So does a tap on a camera.
  if (S.cameras.hit(e.originalEvent.target)) return;
  // Air quality: a tap on a fire opens it; the pin stays.
  if (S.active.id === airQuality.id && S.air.tapped(e.point)) return;
  // Ski resorts: a tap on a lift or a resort's name opens it; the pin stays.
  if (ski.tapped(e.point)) return;
  // A tap near a named peak, hut or trail takes that place (and its name) for the pin.
  const named = namedPlaceAt(S.map, e.point);
  const at = named ?? { lng: e.lngLat.lng, lat: e.lngLat.lat };
  const name = named?.name ?? nameNear(S.map, e.point);
  const put = (p: { lng: number; lat: number }, called: typeof name) => { S.pin.set({ ...p, kind: 'dropped', name: called }); rememberPin({ ...p, name: called }); };
  const tap = ++taps;
  // Rivers: a tap beside a river lands on it, before any peak or trail near.
  if (S.active === rivers) {
    const beside = nameNear(S.map, e.point);
    void S.rivers.snap(e.lngLat.lat, e.lngLat.lng).then((on) => { if (tap === taps) put(on ? { lng: on.lon, lat: on.lat } : at, on ? beside : name); });
    return;
  }
  put({ lng: at.lng, lat: at.lat }, name);
  // Avalanche: the tapped region's forecast opens, as on Avalanche Canada's map.
  if (S.active.id === 'avalanche') S.avy.tapped(e.point, e.lngLat);
});

// Search: a chosen place moves the pin as a tap would, named, and the map flies there.
setupSearch($('search-button') as HTMLButtonElement, {
  choose: (place) => {
    S.pin.set({ lng: place.lon, lat: place.lat, kind: 'dropped', name: place.name });
    rememberPin({ lng: place.lon, lat: place.lat, name: place.name });
    const view = { center: [place.lon, place.lat] as [number, number], zoom: place.zoom ?? Math.max(S.map.getZoom(), 12) };
    // Before the map has loaded, its start-up (the view's padding) would stop a flight part way: it jumps instead.
    if (S.mapReady) S.map.flyTo({ ...view, duration: 900 });
    else S.map.jumpTo(view);
  },
  near: () => { const c = S.map.getCenter(); return { lat: c.lat, lon: c.lng }; },
});

/** Find's round button: the list of hikes over the map, or back to the map. */
function syncFindView(st: SheetState) {
  const b = $('find-view'), list = st === 'up';
  b.innerHTML = list ? icons.tabMap : icons.list;
  b.setAttribute('aria-label', list ? 'Show the map' : 'Show the list');
}
$('find-view').addEventListener('click', () => S.sheet?.set(S.sheet.get() === 'up' ? 'collapsed' : 'up'));

// Sheet: the details are drawn when it is pulled up, and kept fresh while it is.
S.sheet = setupSheet($('sheet'), $('sheet-handle'), (st) => { syncFindView(st); if (st === 'up') { renderDetails(); if (S.active?.combines) void loadSummarySeries(); if (S.active?.id === 'avalanche') S.avy.history(); } });
$('sheet').addEventListener('sheet-drag-start', () => renderDetails());

/** Change one of a layer's settings (remembered between sessions) and redraw what depends on it. */
function setLayerSetting(layer: LayerSlots, key: string, v: string | boolean) {
  S.prefs.layerSettings[layer.id] = { ...(S.prefs.layerSettings[layer.id] ?? {}), [key]: v };
  savePrefs(S.prefs);
  if (layer.id === 'precipitation' && key === 'type') precipLayer.setStyle(precip.precipRenderStyle(v as 'all' | 'rain' | 'snow'));
  // Radar: another product has its own frames and legend.
  if (layer.id === radar.id && key === 'shown') { showLayer(); void loadRadarFrames(true); }
  renderReadout();
  S.scrubber.refresh();
  renderDetails();
  void updateFills();
  if (layer.id === 'avalanche') { syncAtesThumb(); renderLegend(); }
  if (layer.id === airQuality.id) { S.air.changed(); renderLegend(); }
  if (layer === sun) S.sun.changed();
  if (layer === snow) { S.snow.changed(); renderLegend(); }
  if (layer === tide && key === 'shown') { S.tide.changed(); S.stations.setReading(tide.stationReading ?? null); renderLegend(); renderRunAge(); }
  if (layer === waves && key === 'shown') { S.waves.changed(); S.stations.setReading(waves.stationReading ?? null); renderLegend(); }
  if (layer === rivers && key === 'shown') { S.rivers.changed(); renderLegend(); }
  if (key === layer.mapSwitch) syncMapSwitch();
  if (layer === clouds) { syncCloudsThumb(); S.clouds.sideChanged(); }
  if (key === 'feels') void loadPinSky();
}

/** The card went up for the Summary, whose tiles are card up; it comes down again with the next layer. */
let raisedForSummary = false;
/** Show another condition layer (from the layer menu). */
function setActive(l: LayerSlots) {
  if (l === S.active) return;
  S.active = l;
  // The last layer's source border goes; the new layer draws its own (Dec 5).
  clearBorder(S.map);
  showMapFor(l);
  holdWindAnimation();
  syncStreaks();
  if (!l.mapOnly) lastWeather = l;
  // The app opens on the last layer of the map, never on Find or Trips.
  if (!l.ownCard) { S.prefs.layer = l.id; savePrefs(S.prefs); }
  S.stations.setReading(l.stationReading ?? null);
  S.series = null;
  document.body.dataset.fill = '';
  document.body.dataset.series = '';
  showLayer();
  // Each layer keeps its own model choice, and temperature its own steps (GDPS's profile every 3 h).
  rebuildTimeline();
  renderRunAge();
  renderReadout();
  renderDetails();
  void updateFills();
  void loadSeries();
  void loadPinGround();
  void loadPinSky();
  S.scrubber.setStatus('');
  void loadRadarFrames();
  if (l.combines && S.sheet?.get() === 'collapsed') { raisedForSummary = true; S.sheet.set('up'); }
  else if (!l.combines && raisedForSummary) { raisedForSummary = false; if (S.sheet?.get() === 'up') S.sheet.set('collapsed'); }
  if (l.combines || l.ownCard) void loadSummarySeries();
}

/** Units changed in app settings: every number on screen is formatted again. */
function redrawForUnits() {
  S.stations.redraw();
  S.rivers.redraw();
  showLayer();
  const p = S.pin.get();
  if (p) renderPlace(p);
  renderReadout();
  renderRunAge();
  S.scrubber.refresh();
  renderDetails();
  routesPart.redraw();
  // The line on the map is labelled with its height.
  void updateFills();
}

/** The map's own look (light by day, app/map/map-theme.ts) put on everything drawn on it. */
function recolourMapLook() {
  if (!S.mapReady) return;
  const t = mapTheme();
  recolourMap(t);
  recolourFills(t);
  recolourSavedOutlines(t);
  S.avy.recolour(t);
  S.air.recolour(t);
  S.rivers.recolour(t);
  S.clouds.recolour(t);
  routesPart.recolour(t);
  madeUp.recolour(t);
}

/** Theme changed: CSS follows the tokens by itself; the map and canvases are recoloured here. */
function recolourForTheme() {
  mapThemeChanged();
  recolourMapLook();
  // Canvases read the CSS variables when drawn.
  S.scrubber.refresh();
  renderDetails();
}

// The map's stacking order, bottom to top: the base map's ground and water,
// the weather fills, the hillshade and contours, the lines (freezing or snow
// line, saved areas), the labels. Every area adds to it here.
// They go on as soon as the plain ground is in, so the map is not blank while the rest arrives, and no later than
// MAP_PATIENCE_MS after the map can take them: a slow connection does not hold up the weather.
const MAP_PATIENCE_MS = 1200;
S.map.once('style.load', () => {
  const map = S.map;
  // The place, the runs and the forecast need no ground: asked for at once.
  fitPadding();
  // Auto by area (task 6): the models for the screen, then their runs; chosen again each time the map comes to rest.
  map.on('moveend', () => viewSettled());
  openView();
  viewSettled();
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    clearTimeout(patience);
    map.off('sourcedata', groundIn);
    dressMap();
  };
  const groundIn = () => { if (map.isSourceLoaded('protomaps')) start(); };
  const patience = setTimeout(start, MAP_PATIENCE_MS);
  map.on('sourcedata', groundIn);
});
function dressMap(): void {
  const map = S.map;
  const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  addTerrain(map, firstLabel, mapTheme());
  groundCover.attach(map);
  const roofs = () => S.threeD.snowOnRoofs(groundSnow.now(), SNOW_EDGE_M, SNOW);
  groundSnow.onDrawn = roofs;
  // The ground's heights may come after the snow line does.
  // While waves or wind move, the map comes to rest after every picture: only after a move or new ground is there anything to see.
  let looked = false;
  for (const type of ['move', 'sourcedata'] as const) map.on(type, () => { looked = false; });
  map.on('idle', () => { if (!looked) { looked = true; roofs(); } });
  groundSnow.attach(map);
  applyTerrainPrefs();
  // Under the hillshade and contours, so the terrain reads through at any rate.
  const underShading = map.getLayer('hillshade') ? 'hillshade' : firstLabel;
  map.addLayer(drapeSeparator(L.underWeather), underShading);
  map.addLayer(precipLayer, underShading);
  map.addLayer(tempLayer, underShading);
  map.addLayer(windLayer, underShading);
  // Zoomed out on the globe: temperature and wind on the model's own ground (globe task 8).
  map.addLayer(tempGroundLayer, underShading);
  map.addLayer(windGroundLayer, underShading);
  addFreezingLineLayers(firstLabel);
  S.avy.addLayers(underShading, firstLabel);
  S.air.addLayers(underShading, firstLabel);
  S.sun.addLayers(underShading);
  S.snow.addLayers(underShading);
  S.tide.addLayers(underShading);
  S.waves.addLayers(underShading);
  S.rivers.addLayers(firstLabel, mapTheme());
  // Ski resorts (Map panel): the snow under the weather, the runs and lifts over it.
  ski.addLayers(precipLayer.id, firstLabel);
  // The picked route: its line under the labels, its numbered points on top (Routes layer).
  routesPart.addLayers(firstLabel, mapTheme());
  madeUp.addLayers('route-casing', mapTheme());
  drawMadeUpLine();
  if (S.active.ownData) void updateFills();
  applyThreeD();
  addRadarLayer(map, firstLabel);
  S.snow.cornices.addLayer(firstLabel);
  S.waves.addWaves(firstLabel);
  setupTrees3d(map, firstLabel);
  // The forecast's clouds, under the labels; then the 3D wind streaks (the Wind layer holds them on), from Effects.
  S.clouds.addLayers(firstLabel);
  syncCloudsThumb();
  const effects = setupEffects(map, firstLabel);
  syncStreaks = () => effects.setOn('wind', features.get('wind'));
  syncStreaks();
  features.onChange((id) => { if (id === 'clouds') { syncCloudsThumb(); void updateFills(); } if (id === 'wind') syncStreaks(); });
  onForecastWind((w) => effects.setForecastWind(w));
  syncWater = (w, wet) => effects.setWater(w, wet);
  S.mapReady = true;
  void loadRadarFrames();
  drawSavedOutlines();
  // The weather that came before the map could draw it.
  void updateFills();
  // The time or the place looked at moved past sunrise or sunset: the map turns light or dark with it.
  const lookAgain = () => { if (mapThemeChanged()) recolourMapLook(); };
  map.on('moveend', lookAgain);
  S.cursor.subscribe(lookAgain);
  lookAgain();
}
window.addEventListener('resize', fitPadding);
S.map.on('idle', () => { document.body.dataset.idle = 'true'; });
// The wind streaks keep the map redrawing, so its 'idle' never comes while they animate. The map has
// still settled once its style, tiles and terrain are loaded and it is not moving: say so then too.
S.map.on('render', () => {
  if (document.body.dataset.idle === 'true' || !features.get('wind')) return;
  if (S.map.loaded() && S.map.areTilesLoaded() && !S.map.isMoving()) document.body.dataset.idle = 'true';
});

// Installed app: keep the app's own files on the device.
// A section preview (VITE_PREVIEW at build time) is named in the top bar and
// keeps no offline copy, so it never mixes with the installed app.
const preview = import.meta.env.VITE_PREVIEW as string | undefined;
if (preview) {
  document.title = `Tempest · ${preview} preview`;
  $('run-age').dataset.preview = preview;
}

if ('serviceWorker' in navigator && import.meta.env.PROD && !preview) {
  keepAppCopy(S.map);
}

if (cutOff) void import('./perf/check').then((m) => m.showCutOff(cutOff));
if (tester()) void import('./feedback').then((m) => m.startFeedback());
