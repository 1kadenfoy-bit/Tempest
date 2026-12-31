// The app's shared state and the calls the parts make on each other.
//
// app/main.ts starts the app: it creates these once, in order, then each part
// (map, weather fills, forecast data, interface, offline, safety layers) reads
// and changes the state here and redraws through `app`. Parts never import
// main.ts. A shared file (docs/sections/README.md): a change that needs a new
// field or call says why in its pull request.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { TimeCursor } from '../core/time/cursor';
import type { Timeline } from '../core/time/timeline';
import type { PointSeries } from '../core/vocabulary';
import type { SavedArea } from '../core/offline/saved-area';
import type { MemoryStore } from '../core/store/memory-store';
import type { RunMetadata } from '../adapters/openmeteo-maps/run-metadata';
import type { ModelId } from '../adapters/openmeteo-maps/models';
import type { LayerSlots, PinData, ViewSample } from '../layers/contract';
import type { Prefs } from './shell/prefs';
import type { setupScrubber } from './shell/scrubber';
import type { setupSheet } from './shell/sheet';
import type { createPin } from './shell/pin';
import type { AppSettings } from './settings/app-settings';
import type { Basemap } from './map/basemap-router';
import type { ProfileSource } from './data/profile-source';
import type { setupStations } from './stations/stations';
import type { setupCameras } from './cameras/cameras';
import type { setupAir } from './air/air';
import type { setupClouds } from './clouds/clouds';
import type { setupSun } from './sun/sun';
import type { setupSnow } from './snow/snow';
import type { setupTide } from './tide/tide';
import type { setupWaves } from './waves/waves';
import type { setupRivers } from './rivers/rivers';
import type { setupAvalanche } from './avalanche/avalanche';
import type { setupThreeD } from './map/three-d';

export interface AppState {
  prefs: Prefs;
  settings: AppSettings;
  basemap: Basemap;
  map: MapLibreMap;
  /** True once the map's style has loaded and every layer is added. */
  mapReady: boolean;
  /** One time cursor for the whole app. */
  cursor: TimeCursor;
  scrubber: ReturnType<typeof setupScrubber>;
  pin: ReturnType<typeof createPin>;
  sheet: ReturnType<typeof setupSheet> | null;

  /** The condition layers that work, in menu order; one is shown at a time. */
  layers: LayerSlots[];
  active: LayerSlots;

  // The forecast: each model's newest run, the time line joining them, the pin's series.
  runs: Partial<Record<ModelId, RunMetadata>>;
  /** GDPS's separate profile files (its 3-hourly steps), by model. */
  profileRuns: Partial<Record<ModelId, RunMetadata>>;
  timeline: Timeline;
  /**
   * Auto by area (task 6): the models Auto hands over between for the box on
   * screen, chosen again each time the map comes to rest (app/data/forecast.ts,
   * viewSettled), and that box.
   */
  viewChain: ModelId[];
  viewBox?: [number, number, number, number];
  /** The pin's own time line: the best models at the pin (the map's time line when they are the same). */
  pinTimeline: Timeline;
  /** Where the pin was when its time line was made. */
  pinPlace: string;
  /** The first model's run on the time line (saving, offline). */
  run: RunMetadata | null;
  /** The hours before the forecast the cursor can reach (pin only). */
  pastSteps: Date[];
  series: PointSeries | null;
  /** True when the runs come from a saved area (no signal, or saved data only). */
  usingSaved: boolean;
  /** Observed precipitation at the pin for the week's past (HRDPA in Canada, the river forecast centres' in the US), online only. */
  observed: PinData['observed'];
  /** The model's own ground near the pin, per model (wind reads the terrain against it). */
  pinGround: { key: string; values: Record<string, number> | null };
  /** Sunshine and cloud at the pin, for the feels-like's Sky part (app/data/pin-sky.ts). */
  pinSky: PinData['sky'];
  profiles: ProfileSource;
  /** Pin series by layer, place and runs. */
  store: MemoryStore<PointSeries>;

  savedAreas: SavedArea[];
  /** Each saved model run as an area of its own (HRDPS, then RDPS past its end). */
  savedParts: SavedArea[];

  /** What the map holds now, for the details' In view line. */
  view: { cells: ViewSample['cells']; freezing?: [number, number] | undefined };

  // Features with their own map wiring (set up by main.ts, used by others).
  stations: ReturnType<typeof setupStations>;
  cameras: ReturnType<typeof setupCameras>;
  air: ReturnType<typeof setupAir>;
  sun: ReturnType<typeof setupSun>;
  snow: ReturnType<typeof setupSnow>;
  tide: ReturnType<typeof setupTide>;
  waves: ReturnType<typeof setupWaves>;
  rivers: ReturnType<typeof setupRivers>;
  clouds: ReturnType<typeof setupClouds>;
  avy: ReturnType<typeof setupAvalanche>;
  threeD: ReturnType<typeof setupThreeD>;
}

/** Calls between the parts. Each is set once by the part that owns it. */
export interface AppCalls {
  settingsFor(l: LayerSlots): Record<string, string | boolean>;
  setLayerSetting(l: LayerSlots, key: string, v: string | boolean): void;
  setActive(l: LayerSlots): void;
  pinData(): PinData;
  /** The height the weather is read at over the pin (m): its ground, or the one picked on the height tag; null until known. */
  pinHeight(): number | null;
  seriesIndex(): number;
  showLayer(): void;
  renderLegend(): void;
  renderRunAge(): void;
  renderReadout(): void;
  scheduleDetails(): void;
  renderDetails(): void;
  /** Redraw the Summary layer's card, while it is shown. */
  refreshSummary(): void;
  rebuildTimeline(): void;
  updateFills(moving?: boolean): Promise<void>;
  /** The layer menu opened: start on what the other layers need here. */
  warmLayers(): void;
  loadRun(): Promise<void>;
  loadSeries(): Promise<void>;
  loadSummarySeries(): Promise<void>;
  loadPinGround(): Promise<void>;
  loadRadarFrames(force?: boolean): Promise<void>;
  scheduleRadarPin(): void;
  /** Radar: the cursor steps through the frames ECCC holds. */
  setFrameSteps(): void;
  rememberPin(p: { lng: number; lat: number; name: string | null }): void;
  /** True when the Summary (or the route card's weather) needs this layer's data. */
  summaryOn(): boolean;
  summaryWants(l: LayerSlots): boolean;
  /** Draw the route card again (its key points' weather came in). */
  routesRedraw?(): void;
}

/** Filled in by app/main.ts before anything reads it. */
export const S = {} as AppState;
/** Filled in by each part's setup before the app starts drawing. */
export const app = {} as AppCalls;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
