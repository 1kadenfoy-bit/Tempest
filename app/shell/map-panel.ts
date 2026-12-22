// The map panel (grows from the map layers button), laid out as Kaden asked
// (Nov 20): View (2D | 3D), Ground (Plain | Shaded terrain | Satellite, one at
// a time, and a day/night sync toggle) and Overlays (toggle tiles, some with a
// small options row). What each button does to the map is app/map/map-settings.ts
// (Maps section); this file only shows the buttons and calls mapSettings.set.
// The weather lines and 3D animations are switches other sections listen to
// (feature-switches.ts). The choices are remembered in
// prefs.mapSettings. No v8 design: built from the segmented control and tiles.
import { mapSettings, type MapSettings } from '../map/map-settings';
import { satelliteReady } from '../map/satellite';
import { S } from '../state';
import { icons } from './icons';
import { savePrefs } from './prefs';
import { features, type FeatureId } from './feature-switches';

export interface MapPanelState {
  hillshade: boolean;
  contours: boolean;
  /** Left out when 3D terrain cannot work here. */
  terrain3d?: boolean | undefined;
  /** Left out when the base map has no building heights. */
  buildings3d?: boolean | undefined;
  /** The weather stations overlay. */
  stations: boolean;
  /** The cameras overlay. */
  cameras: boolean;
  /** No connection (or saved data only): the stations and cameras switches cannot work. */
  stationsOffline?: boolean | undefined;
}

/** Weather lines and 3D animations: the buttons are here; Weather and Effects listen (app/shell/feature-switches.ts). */
const LINE_FEATURES: [FeatureId, string, string][] = [['snowLine', 'Rain/snow line', icons.mapRainSnow], ['freezingLine', 'Freezing line', icons.mapFreezing]];
const ANIM_FEATURES: [FeatureId, string, string][] = [['clouds', 'Clouds', icons.mapCloud], ['wind', 'Wind', icons.mapWind], ['savedDataWall', 'Saved data wall', icons.mapWall], ['water', 'Water', icons.mapWater], ['trees', 'Trees', icons.mapTrees]];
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

  // View: one two-way switch (the 3D terrain switch). 3D buildings stay a small option under it.
  const view = document.createElement('div');
  view.className = 'segmented';
  view.setAttribute('role', 'group');
  view.setAttribute('aria-label', 'View');
  // 3D buildings is a tile in the 3D animations section, greyed out in 2D.
  let buildingsTile: HTMLButtonElement | null = null;
  const viewBtns = (['2D', '3D'] as const).map((v) => {
    const b = document.createElement('button');
    b.innerHTML = `<span class="seg-icon" aria-hidden="true">${v === '3D' ? icons.mapCube : icons.mapFlat}</span>`;
    b.append(document.createTextNode(v));
    b.dataset.value = v;
    b.setAttribute('aria-pressed', String((v === '3D') === Boolean(state.terrain3d)));
    if (v === '3D') b.setAttribute('aria-label', '3D terrain');
    if (v === '3D' && state.terrain3d === undefined) b.disabled = true;
    b.addEventListener('click', () => {
      const three = v === '3D';
      if (three === Boolean(state.terrain3d)) return;
      state.terrain3d = three;
      viewBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (buildingsTile) buildingsTile.disabled = !three;
      onChange({ ...state });
    });
    return b;
  });
  view.append(...viewBtns);
  // Ground: big tiles, one selected at a time: Terrain and Satellite (Kaden, Nov 22; Plain is gone).
  // 'shaded' is the map settings' name for Terrain. Satellite is always offered; while its picture is
  // still loading it waits, then switches on by itself.
  const ground = document.createElement('div');
  ground.className = 'ground-grid';
  const choices: { id: MapSettings['ground']; label: string }[] = [{ id: 'shaded', label: 'Terrain' }, { id: 'satellite', label: 'Satellite' }];
  const current = m.ground === 'satellite' && satelliteReady() ? 'satellite' : 'shaded';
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
  const satTile = groundBtns[1]!;
  if (!satelliteReady()) {
    satTile.disabled = true;
    satTile.insertAdjacentHTML('beforeend', '<em class="tile-soon">Loading…</em>');
    const poll = window.setInterval(() => {
      if (!ground.isConnected) { clearInterval(poll); return; }
      if (satelliteReady()) { clearInterval(poll); satTile.disabled = false; satTile.querySelector('em')?.remove(); }
    }, 500);
  }

  // Overlays: toggle tiles. Contour lines and weather stations work as they did; the Maps section's overlays call mapSettings.
  const trailsOn = () => { const s = mapSettings.get(); return s.trails || s.huts || s.camps; };
  const stations = tile('Weather stations', state.stations, (on) => { state.stations = on; onChange({ ...state }); }, false, icons.mapStation);
  stations.id = 'stations-switch';
  const cameras = tile('Cameras', state.cameras, (on) => { state.cameras = on; onChange({ ...state }); }, false, icons.mapCamera);
  cameras.id = 'cameras-switch';
  if (state.stationsOffline) { stations.disabled = true; cameras.disabled = true; }
  const one = (label: string, key: keyof MapSettings, icon: string) => tile(label, Boolean(mapSettings.get()[key]), (on) => setMap({ [key]: on }), false, icon);
  const grid = document.createElement('div');
  grid.className = 'toggle-grid';
  // Trail names and peak heights are always on, so they are not choices here. Each boundary kind is its own tile.
  grid.append(
    tile('Trails, huts and campsites', trailsOn(), (on) => setMap({ trails: on, huts: on, camps: on }), false, icons.mapTrails),
    one('Peaks', 'peaks', icons.mapPeaks),
    one('Contour lines', 'contours', icons.mapContours),
    one('Small roads', 'smallRoads', icons.mapRoads),
    one('Ski resorts', 'skiLifts', icons.mapSki),
    one('Park boundaries', 'parkBoundaries', icons.mapPark),
    one('Regional boundaries', 'regionBoundaries', icons.mapRegion),
    one('Municipal boundaries', 'municipalBoundaries', icons.mapCity),
    stations,
    cameras,
    ...LINE_FEATURES.map(featureTile),
  );
  const overlays = section('OVERLAYS', grid);
  if (state.stationsOffline) {
    const note = document.createElement('span');
    note.className = 'toggle-note';
    note.textContent = 'Needs a connection';
    overlays.append(note);
  }

  // 3D animations (Kaden, Nov 22). Clouds, wind, saved data wall, water and trees are switches the Effects section
  // listens to; the day/night sync works now: the map's sun and shadows follow the time scrubber, on Terrain and on Satellite.
  const sun = tile('Sync map day/night time', m.sun, (on) => setMap({ sun: on }), false, icons.mapDayNight);
  sun.id = 'sun-switch';
  const animGrid = document.createElement('div');
  animGrid.className = 'toggle-grid';
  if (state.buildings3d !== undefined) {
    buildingsTile = tile('3D buildings', Boolean(state.buildings3d), (on) => { state.buildings3d = on; onChange({ ...state }); }, false, icons.mapBuildings);
    buildingsTile.disabled = !state.terrain3d;
  }
  animGrid.append(sun, ...(buildingsTile ? [buildingsTile] : []), ...ANIM_FEATURES.map(featureTile));

  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  wrap.append(section('VIEW', view), section('GROUND', ground), overlays, section('3D ANIMATIONS', animGrid));
  return wrap;
}
