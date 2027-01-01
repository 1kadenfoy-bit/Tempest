// The Open-Meteo models as source catalogue entries (core/sources/catalogue.ts):
// what each gives, where (its outline, read from the starter library through
// render/openmeteo-starter), when, how sharp, and who made it. The models the
// app shows today are MODELS (./models.ts); the others are catalogue entries
// only, for Auto by area (docs/tasks/globe.md, tasks 6 and 8).
//
// Read Dec 3, 2026 from each model's latest.json in Open-Meteo's map files and
// from Open-Meteo's server code (docs/05-data-sources.md, "Models by region"):
//
// | Model   | Map files (surface; profile)          | Grid   | Reach                         | Runs a day |
// | HRRR    | ncep_hrrr_conus                       | 3 km   | 18 h; 48 h at 00, 06, 12, 18 Z | 24         |
// | RRFS    | ncep_rrfs_conus                       | 3 km   | 84 h                          | 4          |
// | GFS     | ncep_gfs013; ncep_gfs025              | 13 km  | 16 days                       | 4          |
// | ICON-D2 | dwd_icon_d2                           | 2 km   | 48 h                          | 8          |
// | ICON-EU | dwd_icon_eu                           | 7 km   | 5 days                        | 8          |
// | ICON    | dwd_icon                              | 13 km  | 7.5 days                      | 4          |
//
// NAM 3 km (ncep_nam_conus) is in the starter library and the point service
// (60 h, hourly) but has no map files (no latest.json, nothing listed under
// data_spatial/): NOAA retired it on Nov 3, 2026. Its successor RRFS fits
// between HRRR and GFS instead: 3 km on HRRR's grid, 84 h, the full height
// profile, in the map files.
import { PROFILE_LEVELS } from '../../core/vocabulary';
import { WORLD, isWorldBox, outlineFromRing, type Area } from '../../core/sources/area';
import type { ModelChain, SourceEntry } from '../../core/sources/catalogue';
import { domainOutline } from '../../render/openmeteo-starter';
import { MODELS, originators, type ModelId } from './models';

/** The model's temperature and height on pressure levels (the input to terrain correction). */
export const TEMPERATURE_PROFILE = 'temperature profile';
/** Wind on pressure levels (the wind layer's ridge-height wind). */
export const WIND_PROFILE = 'wind profile';

const SURFACE = ['precipitation', 'snowfall_water_equivalent', 'temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'] as const;

export type Maker = keyof typeof originators;

export interface ModelEntry extends SourceEntry {
  kind: 'model';
  label: string;
  maker: Maker;
  /** Map-file model for the surface values. */
  mapModel: string;
  /** Map-file model holding the pressure-level profile, when it differs. */
  profileMapModel?: string;
  /** The point service's name for it. */
  apiModel: string;
  /** Which of the app's profile levels (core/vocabulary.ts) its files carry; empty without a profile. */
  profileLevels: readonly number[];
  /** Wind stored as speed and direction, or as east and north parts (the reader turns parts into speed and direction). */
  windStored: 'speed' | 'parts';
  /** In the app's model menus today (MODELS); the others wait for Auto by area. */
  shown: boolean;
}

const ALL = [...PROFILE_LEVELS];
/** The app's levels a model's files lack, as read Dec 3, 2026. */
const without = (...missing: number[]) => ALL.filter((l) => !missing.includes(l));

interface Declared {
  id: string; label: string; name: string; maker: Maker; mapModel: string; profileMapModel?: string | undefined; apiModel: string;
  gridKm: number; reachHours: number; perDay: number; profileLevels: readonly number[]; windStored: 'speed' | 'parts';
}

const shownModel = (id: ModelId, profileLevels: readonly number[], perDay = MODELS[id].runsPerDay): Declared => {
  const m = MODELS[id];
  return {
    id, label: m.label, name: m.fullName, maker: id === 'ecmwf' ? 'ecmwf' : 'eccc', mapModel: m.mapModel, profileMapModel: m.profileMapModel,
    apiModel: m.apiModel, gridKm: m.gridKm, reachHours: m.reachHours, perDay, profileLevels, windStored: 'speed',
  };
};

const DECLARED: Declared[] = [
  shownModel('hrdps', ALL),
  // No pressure levels in its files (Dec 18), and in no chain: a choice by hand.
  shownModel('hrdps-west', []),
  shownModel('rdps', ALL),
  shownModel('gdps', ALL),
  // Its levels are in ECMWF's 25 km files (checked Jan 1, 2027).
  { ...shownModel('ecmwf', without(1015, 985, 970, 950, 900, 875, 800, 750, 650)), windStored: 'parts' },
  {
    id: 'hrrr', label: 'HRRR', name: 'High-Resolution Rapid Refresh', maker: 'noaa', mapModel: 'ncep_hrrr_conus', apiModel: 'gfs_hrrr',
    gridKm: 3, reachHours: 48, perDay: 24, profileLevels: without(1015, 985, 970), windStored: 'parts',
  },
  {
    id: 'rrfs', label: 'RRFS', name: 'Rapid Refresh Forecast System (NAM’s successor)', maker: 'noaa', mapModel: 'ncep_rrfs_conus', apiModel: 'ncep_rrfs_conus',
    gridKm: 3, reachHours: 84, perDay: 4, profileLevels: without(1015, 985, 970), windStored: 'speed',
  },
  {
    id: 'gfs', label: 'GFS', name: 'Global Forecast System', maker: 'noaa', mapModel: 'ncep_gfs013', profileMapModel: 'ncep_gfs025', apiModel: 'gfs_global',
    gridKm: 13, reachHours: 384, perDay: 4, profileLevels: without(1015, 985, 970), windStored: 'parts',
  },
  {
    id: 'icon-d2', label: 'ICON-D2', name: 'ICON-D2 (Germany and the Alps)', maker: 'dwd', mapModel: 'dwd_icon_d2', apiModel: 'icon_d2',
    gridKm: 2, reachHours: 48, perDay: 8, profileLevels: without(1015, 985, 970, 925, 900, 875, 800, 750, 650), windStored: 'parts',
  },
  {
    id: 'icon-eu', label: 'ICON-EU', name: 'ICON-EU (Europe)', maker: 'dwd', mapModel: 'dwd_icon_eu', apiModel: 'icon_eu',
    gridKm: 7, reachHours: 120, perDay: 8, profileLevels: without(1015, 985, 970, 875, 750, 650), windStored: 'parts',
  },
  {
    id: 'icon', label: 'ICON', name: 'ICON (global)', maker: 'dwd', mapModel: 'dwd_icon', apiModel: 'icon_global',
    gridKm: 13, reachHours: 180, perDay: 4, profileLevels: without(1015, 985, 970, 875, 750, 650), windStored: 'parts',
  },
];

/** A model's area, from its grid's outline in the starter library; a whole-Earth grid is the world. */
export function modelArea(mapModel: string, name: string): Area {
  const ring = domainOutline(mapModel);
  return isWorldBox(ring) ? { ...WORLD, name: 'The world' } : outlineFromRing(name, ring);
}

const COVERS: Record<string, string> = {
  hrdps: 'Canada and the northern US', 'hrdps-west': 'Most of BC, western Alberta and Washington', rdps: 'North America', hrrr: 'The lower 48 states', rrfs: 'The lower 48 states', 'icon-d2': 'Germany, Switzerland, Austria and the Alps', 'icon-eu': 'Europe',
};

let built: ModelEntry[] | null = null;
/** Every Open-Meteo model in the catalogue (outlines read once, on first use). */
export function modelEntries(): ModelEntry[] {
  return (built ??= DECLARED.map((d): ModelEntry => {
    const maker = originators[d.maker];
    return {
      id: d.id, name: d.name, label: d.label, kind: 'model', maker: d.maker,
      mapModel: d.mapModel, ...(d.profileMapModel ? { profileMapModel: d.profileMapModel } : {}), apiModel: d.apiModel,
      variables: [...SURFACE, ...(d.profileLevels.length ? [TEMPERATURE_PROFILE, WIND_PROFILE] : [])],
      area: modelArea(d.mapModel, COVERS[d.id] ?? d.label),
      time: { kind: 'forecast', reachHours: d.reachHours, stepMinutes: 60, perDay: d.perDay },
      gridKm: d.gridKm,
      offline: true,
      licence: maker.licence,
      attribution: maker.attribution,
      link: maker.link,
      profileLevels: d.profileLevels,
      windStored: d.windStored,
      shown: d.id in MODELS,
    };
  }));
}

/**
 * The chains, finest first (docs/tasks/globe.md, task 2). Canada's first
 * where they overlap; GDPS is the world model everywhere else and the last
 * fallback after every chain. ECMWF IFS and HRDPS West are in no chain:
 * choices by hand, without height data.
 */
export const CHAINS: ModelChain[] = [
  { id: 'canada', name: 'Canada', models: ['hrdps', 'rdps', 'gdps'], priority: 0 },
  { id: 'us', name: 'United States', models: ['hrrr', 'rrfs', 'gfs'], priority: 1 },
  { id: 'europe', name: 'Europe', models: ['icon-d2', 'icon-eu', 'icon'], priority: 2 },
  { id: 'world', name: 'World', models: ['gdps'], priority: 9, world: true },
];
