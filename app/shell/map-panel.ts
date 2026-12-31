// The map panel (grows from the map options button): Ground (Terrain or
// Satellite, one at a time, on the Routes layer only) and what else is on the
// map (toggle tiles). The map is always in 3D, so there is no 2D or 3D choice. What each button does to the map is app/map/map-settings.ts
// (Maps section); this file only shows the buttons and calls mapSettings.set.
// The weather lines and 3D animations are switches other sections listen to
// (feature-switches.ts). The choices are remembered in
// prefs.mapSettings. No v8 design: built from the segmented control and tiles.
import { mapSettings, type MapSettings } from '../map/map-settings';
import { threeDHere } from '../map/three-d';
import { pickedSeason, pickSeason } from '../map/season';
import { S } from '../state';
import { icons } from './icons';
import { howButton } from './method';
import { MAP_METHOD } from '../map/method';
import { savePrefs } from './prefs';
import { features, type FeatureId } from './feature-switches';

export interface MapPanelState {
  hillshade: boolean;
  contours: boolean;
  /** Left out where the map is not in 3D, or the base map has no building heights. */
  buildings3d?: boolean | undefined;
  /** The weather stations overlay. */
  stations: boolean;
  /** The river gauges over the other layers; the Rivers layer always shows them. */
  gauges: boolean;
  /** Why none of the stations are on the map now, when the layer is the reason. */
  stationsNone?: string | undefined;
  /** The cameras overlay. */
  cameras: boolean;
  /** No connection (or saved data only): the stations and cameras switches cannot work. */
  stationsOffline?: boolean | undefined;
}

/** Weather lines and 3D animations: the buttons are here; Weather and Effects listen (app/shell/feature-switches.ts). */
const LINE_FEATURES: [FeatureId, string, string][] = [['snowLine', 'Rain/snow line', icons.mapRainSnow], ['freezingLine', 'Freezing line', icons.mapFreezing]];
const ANIM_FEATURES: [FeatureId, string, string][] = [['clouds', 'Clouds', icons.mapCloud]];
const featureTile = ([id, label, icon]: [FeatureId, string, string]) => {
  const t = tile(label, features.get(id), (on) => features.set(id, on), false, icon);
  t.dataset.feature = id;
  return t;
};

/** Change map settings, redraw the map, and remember the choice. */
function setMap(change: Partial<MapSettings>): void {
  mapSettings.set(change);
  S.prefs.mapSettings = { ...mapSettings.get() };
  savePrefs(S.prefs);
}

function tile(label: string, on: boolean, onChange: (on: boolean) => void, soon = false, icon?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'toggle-tile';
  b.setAttribute('aria-pressed', String(on && !soon));
  const lead = icon ? `<span class="tile-icon" aria-hidden="true">${icon}</span>` : '';
  b.innerHTML = soon ? `${lead}<span></span>` : `${lead}<span></span>${icons.check}`;
  b.querySelector('span:not(.tile-icon)')!.textContent = label;
  if (soon) {
    b.disabled = true;
    b.dataset.soon = 'true';
    b.querySelector('span:not(.tile-icon)')!.insertAdjacentHTML('afterend', '<em class="tile-soon">Soon</em>');
    return b;
  }
  b.addEventListener('click', () => {
    const next = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(next));
    onChange(next);
  });
  return b;
}

/** The day's own season, or one to try: what the landscapes wear (app/map/season.ts). */
function seasonPicker(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'segmented';
  const buttons = ([[null, 'Today'], ['spring', 'Spring'], ['summer', 'Summer'], ['fall', 'Fall'], ['winter', 'Winter']] as const).map(([season, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.season = season ?? 'today';
    b.setAttribute('aria-pressed', String(pickedSeason() === season));
    b.addEventListener('click', () => { pickSeason(season); buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
    return b;
  });
  box.append(...buttons);
  return box;
}

function section(title: string, ...kids: HTMLElement[]): HTMLElement {
  const g = document.createElement('div');
  g.className = 'group';
  const t = document.createElement('span');
  t.className = 'group-title';
  t.textContent = title;
  g.append(t, ...kids);
  return g;
}

export function mapPanelBody(state: MapPanelState, onChange: (s: MapPanelState) => void, _offlineGroup?: HTMLElement): HTMLElement {
  void _offlineGroup;
  const m = mapSettings.get();

  // Ground: big tiles, one selected at a time: Terrain and Satellite (Kaden, Nov 22; Plain is gone).
  // 'shaded' is the map settings' name for Terrain. Offered on the Routes layer alone (Kaden, Dec 22 2026):
  // the other layers draw their colours over the ground.
  const ground = document.createElement('div');
  ground.className = 'ground-grid';
  const choices: { id: MapSettings['ground']; label: string }[] = [{ id: 'shaded', label: 'Terrain' }, { id: 'satellite', label: 'Satellite' }];
  const current = m.ground === 'satellite' ? 'satellite' : 'shaded';
  const groundBtns = choices.map((c) => {
    const b = document.createElement('button');
    b.className = 'ground-tile';
    b.dataset.ground = c.id;
    b.setAttribute('aria-pressed', String(c.id === current));
    b.innerHTML = `<span class="tile-icon" aria-hidden="true">${c.id === 'satellite' ? icons.mapSatellite : icons.mapTerrain}</span><span></span>`;
    b.querySelector('span:not(.tile-icon)')!.textContent = c.label;
    b.addEventListener('click', () => {
      setMap({ ground: c.id });
      groundBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    return b;
  });
  ground.append(...groundBtns);

  // Overlays: toggle tiles. Contour lines and weather stations work as they did; the Maps section's overlays call mapSettings.
  const trailsOn = () => { const s = mapSettings.get(); return s.trails || s.huts || s.camps; };
  const stations = tile('Weather stations', state.stations, (on) => { state.stations = on; onChange({ ...state }); }, false, icons.mapStation);
  stations.id = 'stations-switch';
  const gauges = tile('River gauges', state.gauges, (on) => { state.gauges = on; onChange({ ...state }); }, false, icons.mapGauge);
  gauges.id = 'gauges-switch';
  const cameras = tile('Cameras', state.cameras, (on) => { state.cameras = on; onChange({ ...state }); }, false, icons.mapCamera);
  cameras.id = 'cameras-switch';
  if (state.stationsOffline) { stations.disabled = true; gauges.disabled = true; cameras.disabled = true; }
  const one = (label: string, key: keyof MapSettings, icon: string) => tile(label, Boolean(mapSettings.get()[key]), (on) => setMap({ [key]: on }), false, icon);
  const grid = document.createElement('div');
  grid.className = 'toggle-grid';
  // Trail names and peak heights are always on, so they are not choices here. Each boundary kind is its own tile.
  grid.append(
    tile('Trails, huts and campsites', trailsOn(), (on) => setMap({ trails: on, huts: on, camps: on }), false, icons.mapTrails),
    one('Peaks', 'peaks', icons.mapPeaks),
    one('Contour lines', 'contours', icons.mapContours),
    ...(threeDHere() ? [one('Snow on the ground', 'snow', icons.mapRainSnow), one('Waves on the water', 'waves', icons.mapWaves)] : []),
    one('Small roads', 'smallRoads', icons.mapRoads),
    one('Ski resorts', 'skiLifts', icons.mapSki),
    one('Park boundaries', 'parkBoundaries', icons.mapPark),
    one('Regional boundaries', 'regionBoundaries', icons.mapRegion),
    one('Municipal boundaries', 'municipalBoundaries', icons.mapCity),
    stations,
    gauges,
    cameras,
    ...LINE_FEATURES.map(featureTile),
  );
  const overlays = section('On the map', grid);
  const why = state.stationsOffline ? 'Needs a connection' : state.stationsNone;
  if (why) {
    const note = document.createElement('span');
    note.className = 'toggle-note';
    note.textContent = why;
    overlays.append(note);
  }

  // Clouds is a switch the Effects section
  // listens to; the day/night sync works now: the map's sun and shadows follow the time scrubber, on Terrain and on Satellite.
  const sun = tile('Sync map day/night time', m.sun, (on) => setMap({ sun: on }), false, icons.mapDayNight);
  sun.id = 'sun-switch';
  const animGrid = document.createElement('div');
  animGrid.className = 'toggle-grid';
  const buildings = state.buildings3d === undefined ? [] : [tile('3D buildings', state.buildings3d, (on) => { state.buildings3d = on; onChange({ ...state }); }, false, icons.mapBuildings)];
  const trees = threeDHere() ? [one('3D landscapes', 'trees3d', icons.mapTree)] : [];
  animGrid.append(sun, ...buildings, ...trees, ...ANIM_FEATURES.map(featureTile));

  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  wrap.append(...(S.active.mapOnly ? [section('Ground', ground)] : []), overlays, section('Light, buildings and clouds', animGrid), ...(threeDHere() ? [section('Season of the landscapes', seasonPicker())] : []), howButton(MAP_METHOD));
  return wrap;
}
