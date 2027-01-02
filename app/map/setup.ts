// The map itself (Maps section): creating it over the base map, its padding
// above the sheet, the terrain switches, the pin's start (your location, the
// last pin, or the North Shore), the locate button, the map panel, and the
// base map's colours for a theme. Moved out of app/main.ts; it reads the
// shared state in app/state.ts.
import type { LngLatLike, Map as MapLibreMap } from 'maplibre-gl';
import { S, app, $ } from '../state';
import { capFrames } from './frame-cap';
import { crashedAt, noteView } from './last-view';
import { maplibregl } from './maplibre';
import { applyMapSettings, mapSettings } from './map-settings';
import { registerWaterImages } from './water';
import { registerTreeImages } from './trees';
import { groundSnow } from './snow';
import { groundCover } from './landscape';
import { viewOf, type Spot } from '../../core/geo/route-view';
import { refreshBloom, setupBloom } from './bloom';
import { lightFrames } from './light-frames';
import { showShape, startDrawing } from './draw-shape';
import { mapTheme } from './map-theme';
import { applyBaseTheme, topoStyle } from './style';
import { setMapLayer } from './map-layer';
import { applyTerrainTheme } from './terrain';
import { hasBuildingHeights, leanAt, MAX_LEAN, threeDHere } from './three-d';
import { globeProjection, minZoomFor } from './globe';
import { mapPanelBody } from '../shell/map-panel';
import { closePanel, isOpenFrom, openPanel } from '../shell/panel';
import { savePrefs } from '../shell/prefs';
import { savedOnlyActive } from '../data/connection';
import { offlineGroup } from '../offline/offline-panel';
import { openSaveBox, openSavedList } from '../offline/wiring';
import type { Theme } from '../theme/tokens';
import type { LayerSlots } from '../../layers/contract';

/** North Shore, the start region on every design screen. */
export const NORTH_SHORE: [number, number] = [-123.02, 49.38];

/** The zoom a place is shown at. Leaning in, the view reaches far past its middle, so it starts one step closer than on the flat map. */
export const startZoom = () => (threeDHere() ? 12 : 11);

/** Whether the base map carries building heights (3D buildings need them). */
const buildingsOk = () => hasBuildingHeights(S.basemap.manifest.vector_layers);

/** The map in 3D, with the buildings raised where they are switched on (app/map/three-d.ts). */
export const applyThreeD = () => S.threeD.apply({ terrain: threeDHere(), buildings: threeDHere() && buildingsOk() && S.prefs.buildings3d });

/** The map over the base map, centred on the last pin (or the North Shore). */
export function createMap(): MapLibreMap {
  const style = topoStyle(S.basemap.source, mapTheme());
  const openingAt: [number, number] = crashedAt ? crashedAt.center : S.prefs.lastPin ? [S.prefs.lastPin.lng, S.prefs.lastPin.lat] : NORTH_SHORE;
  const map = new maplibregl.Map({
  container: 'map',
  // MapLibre's globe (app/map/globe.ts; ?flat for the flat map).
  style: { ...(mapSettings.get().trees3d ? groundCover.startStyle(style, openingAt) : style), ...globeProjection() },
  center: openingAt,
  zoom: crashedAt?.zoom ?? startZoom(),
  pitch: threeDHere() ? leanAt(crashedAt?.zoom ?? startZoom()) : 0,
  maxPitch: MAX_LEAN,
  minZoom: minZoomFor(),
  // Close enough to stand among the trees where the map is in 3D.
  maxZoom: threeDHere() ? 18 : 16,
  // No bounds: the whole Earth (Maps rule 25). The weather stays over BC until task 8 (app/weather/fills.ts).
  attributionControl: false,
  // Memory on phones. Safari reloads the page when it runs out, which 3D on
  // an iPhone did while zooming in (Nov 21). Drawing at 2x instead of the
  // phone's 3x needs less than half the graphics memory (3D keeps a picture
  // of every tile at that sharpness), and keeping map pieces for two zoom
  // levels instead of five holds fewer of them at once.
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  maxTileCacheZoomLevels: 2,
  dragRotate: false,
});
capFrames(map);
map.touchZoomRotate.disableRotation();
map.touchPitch.disable();
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
foldCredits(map);
registerWaterImages(map);
registerTreeImages(map);
// A hook for tests of the drawing tool until the save card calls it (docs/plans/offline-save.md).
(window as unknown as { tempestDraw: { startDrawing: typeof startDrawing; showShape: typeof showShape } }).tempestDraw = { startDrawing, showShape };
(window as unknown as { tempestMap: typeof map }).tempestMap = map;
  return map;
}
/**
 * The map's credits stand open when the app opens and fold to their "i" five seconds after the map is drawn, or as
 * soon as it is moved, as OpenStreetMap's attribution guidelines allow. A tap on the "i" opens them again.
 */
function foldCredits(map: MapLibreMap): void {
  const box = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  map.once('load', () => setTimeout(() => box?.classList.remove('maplibregl-compact-show'), 5000));
}
/** The part of the screen the map's middle sits in the middle of: what the card and the buttons at the top leave free. */
function freeMap(): { top: number; bottom: number; left: number; right: number } {
  const sheet = S.sheet;
  // The weather card keeps the v8 card's height, so the centre does not move as the card grows and shrinks (Dec 15 2026).
  if (!S.active.ownCard) return { top: 0, bottom: sheet ? sheet.mapBottom() : 320, left: 0, right: 0 };
  const bar = document.querySelector('.topbar')!.getBoundingClientRect();
  // Pulled up, Find's list hides the map; a trip's page and Trips keep it above them.
  return { top: Math.round(bar.bottom), bottom: sheet ? Math.round(sheet.covered(document.body.dataset.page === 'find')) : 320, left: 0, right: 0 };
}
let fitting = false;
export const fitPadding = () => {
  const want = freeMap(), now = S.map.getPadding();
  if ((Object.keys(want) as (keyof typeof want)[]).every((k) => want[k] === (now[k] ?? 0))) return;
  // Setting it stops a flight part way: it waits for the map to arrive.
  if (S.map.isMoving()) {
    if (!fitting) { fitting = true; S.map.once('moveend', () => { fitting = false; fitPadding(); }); }
    return;
  }
  S.map.setPadding(want);
};

/** Brings places into the free part of the map, looking in a direction with a share of the zoom's own lean. */
export function lookAt(points: Spot[], look: { bearing: number; lean: number; around: { x: number; top: number; bottom: number }; from: number; to: number }): void {
  const padding = freeMap(), box = S.map.getContainer();
  const width = box.clientWidth, height = box.clientHeight;
  const middle = { x: width / 2, y: (padding.top + height - padding.bottom) / 2 };
  const bar = Math.max(padding.top, ...['.topbar', '.under-pill'].map((q) => document.querySelector(q)!.getBoundingClientRect().bottom));
  const y0 = bar + look.around.top, x0 = Math.min(look.around.x, middle.x - 40);
  const free = { x0, x1: width - x0, y0, y1: Math.max(y0 + 40, height - padding.bottom - look.around.bottom) };
  const lean = (zoom: number) => (threeDHere() ? leanAt(zoom) * look.lean : 0);
  const view = viewOf(points, { width, height, fieldOfView: S.map.getVerticalFieldOfView(), free, middle }, threeDHere() ? look.bearing : 0, lean, look);
  // The heights are true to the ground, which the map raises by itself.
  const to = { ...view, padding };
  if (S.mapReady) S.map.easeTo({ ...to, duration: 900 }); else S.map.jumpTo(to);
}

// Terrain switches: the map's settings decide (app/map/map-settings.ts), including the panel's hillshade and contour switches.
export const applyTerrainPrefs = () => applyMapSettings(S.map);
export function startFromLastOrDefault() {
  if (S.prefs.lastPin) {
    S.pin.set({ lng: S.prefs.lastPin.lng, lat: S.prefs.lastPin.lat, kind: 'last', name: S.prefs.lastPin.label || null });
  } else {
    S.pin.set({ lng: NORTH_SHORE[0], lat: NORTH_SHORE[1], kind: 'dropped', name: null });
  }
}

/** The app has opened: on you, or after a crash where the map was, with its pin. */
export function openView(): void {
  if (crashedAt) {
    const { center, zoom, pitch, bearing, pin } = crashedAt;
    S.map.jumpTo({ center, zoom, ...(threeDHere() ? { pitch, bearing } : {}) });
    if (pin && !S.pin.get()) S.pin.set(pin);
  }
  // With a pin picked already the phone is not asked.
  locate(false);
  noteView(S.map, () => S.pin.get());
}

export function locate(fly: boolean) {
  if (!('geolocation' in navigator)) { if (!S.pin.get()) startFromLastOrDefault(); return; }
  // At start, a place already picked (searched before the map had loaded) stays picked: the phone is not asked.
  if (!fly && S.pin.get()) return;
  $('locate').dataset.busy = 'true';
  const before = S.pin.get();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      delete $('locate').dataset.busy;
      // A place picked (searched, tapped) while the phone was still finding itself stays picked: the last choice wins.
      const now = S.pin.get();
      if (now && (!before || now.lng !== before.lng || now.lat !== before.lat)) return;
      const { longitude: lng, latitude: lat } = pos.coords;
      S.pin.set({ lng, lat, kind: 'you', name: null });
      app.rememberPin({ lng, lat, name: null });
      if (fly) S.map.easeTo({ center: [lng, lat] as LngLatLike, zoom: Math.max(S.map.getZoom(), startZoom()), duration: 600 });
      // The zoom is said too: while the globe is still being set up, a move north or south would change it by itself.
      else S.map.jumpTo({ center: [lng, lat], zoom: S.map.getZoom() });
    },
    () => {
      delete $('locate').dataset.busy;
      if (!S.pin.get()) startFromLastOrDefault();
    },
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
  );
}

/** Theme changed: the base map, terrain and 3D buildings follow. */
export function recolourMap(t: Theme): void {
  applyBaseTheme(S.map, t);
  applyTerrainTheme(S.map, t);
  S.threeD.applyTheme(t);
  groundCover.draw();
  groundSnow.draw();
  refreshBloom();
}

/**
 * The condition layer shown changed. The satellite ground belongs to the layers
 * of the map only (the plain Map, Find and Trips): it comes and goes with them. Before the map is
 * ready only the choice is noted; the map's settings are applied once it is.
 */
export function showMapFor(layer: Pick<LayerSlots, 'id' | 'mapOnly'>): void {
  if (setMapLayer(layer.id, Boolean(layer.mapOnly)) && S.mapReady) applyMapSettings(S.map);
}

/** The locate button, the place line and the map panel. */
export function setupMapControls(): void {
setupBloom();
lightFrames(S.map);
$('locate').addEventListener('click', () => locate(true));

$('place-line').addEventListener('click', () => {
  const p = S.pin.get();
  if (p) S.map.easeTo({ center: [p.lng, p.lat], duration: 500 });
});
$('map-layers').addEventListener('click', () => { if (isOpenFrom($('map-layers'))) closePanel(); else openMapOptions($('map-layers')); });
}

/** The map options, from the button given. */
function openMapOptions(origin: HTMLElement): void {
  openPanel({
    origin,
    title: 'Map options',
    caption: '',
    body: mapPanelBody({
      hillshade: S.prefs.hillshade, contours: S.prefs.contours, buildings3d: threeDHere() && buildingsOk() ? S.prefs.buildings3d : undefined,
      stations: S.prefs.stations, gauges: S.prefs.gauges, cameras: S.prefs.cameras, stationsOffline: !navigator.onLine || savedOnlyActive(),
      stationsNone: S.active.stationReading ? undefined : `No weather station measures what ${S.active.title} shows`,
    }, (s) => {
      if (s.stations !== S.prefs.stations) S.stations.setEnabled(s.stations);
      S.prefs.stations = s.stations;
      if (s.gauges !== S.prefs.gauges) S.rivers.setGauges(s.gauges);
      S.prefs.gauges = s.gauges;
      if (s.cameras !== S.prefs.cameras) S.cameras.setEnabled(s.cameras);
      S.prefs.cameras = s.cameras;
      S.prefs.hillshade = s.hillshade;
      S.prefs.contours = s.contours;
      S.prefs.buildings3d = s.buildings3d ?? false;
      savePrefs(S.prefs);
      applyTerrainPrefs();
      applyThreeD();
    }, offlineGroup(S.savedAreas, {
      choose: () => {
        closePanel();
        openSaveBox();
      },
      list: () => openSavedList(),
    }, !!S.run && !S.usingSaved)),
  });
}
