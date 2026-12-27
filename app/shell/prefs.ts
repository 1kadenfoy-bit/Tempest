// Settings kept between sessions on this device. Browser storage can be
// missing or cleared; every read falls back to the defaults.
export interface LastPin { lng: number; lat: number; label: string }

export interface Prefs {
  hillshade: boolean;
  contours: boolean;
  /** 3D buildings (map panel), off by default. */
  buildings3d: boolean;
  /** The weather stations overlay (map panel), off by default. */
  stations: boolean;
  /** The river gauges over the other layers (map panel), off by default. */
  gauges: boolean;
  /** The cameras overlay (map panel), off by default. */
  cameras: boolean;
  lastPin: LastPin | null;
  windowHours: number;
  /** The condition layer shown. */
  layer: string;
  /** Each layer's model: 'chain' or one model's id, by layer id. */
  layerModels: Record<string, string>;
  /** Each layer's settings, by layer id. */
  layerSettings: Record<string, Record<string, string | boolean>>;
  /** Read only saved areas, never the network (weak signal hangs requests and drains the battery). */
  savedOnly: boolean;
  /** App settings: the unit system for every number shown. */
  units: 'metric' | 'imperial';
  /** App settings: show every time in UTC instead of the place's time. */
  utc?: boolean;
  /** App settings: dark, light, or like the phone. */
  theme: 'dark' | 'light' | 'system';
  /** Which look the choices were made in; 2 is the always-3D mockup's (Dec 23 2026), 3 has its towns with raised buildings (Dec 24 2026). */
  look?: number;
  /** Forecast summary window: each layer's strip on or off, by layer id; a layer not listed takes its default (app/summary/choice.ts). */
  summaryLayers: Record<string, boolean>;
  /** The map panel's choices (ground, overlays, sun), as app/map/map-settings.ts names them; what is not listed takes the map's default. */
  mapSettings: Record<string, string | boolean>;
  /** The map panel's weather lines and 3D animations (app/shell/feature-switches.ts), by id. */
  features?: Record<string, boolean>;
}

const KEY = 'tempest.prefs.v1';
const defaults: Prefs = { hillshade: true, contours: true, buildings3d: true, stations: false, gauges: false, cameras: false, lastPin: null, windowHours: 48, layer: 'precipitation', layerSettings: {}, layerModels: {}, savedOnly: false, units: 'metric', theme: 'system', look: 3, summaryLayers: {}, mapSettings: {} };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaults };
    const saved = JSON.parse(raw) as Partial<Prefs>;
    // The new look follows the phone (Kaden, Dec 23 2026: the mockup's light and dark). Dark was the start before
    // it, so a phone that only ever had that follows too, once; a choice made since stays.
    if ((saved.look ?? 1) < 2 && saved.theme === 'dark') saved.theme = 'system';
    // Buildings stand up in towns unless switched off since (Kaden, Dec 24 2026: "cities need to be improved"); they began switched off.
    if ((saved.look ?? 1) < 3) { saved.buildings3d = true; saved.look = 3; }
    // "Saved data only" is gone from settings (Kaden, Nov 22): a phone that had it on must not stay stuck in it.
    return { ...defaults, ...saved, savedOnly: false };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(p: Prefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}
