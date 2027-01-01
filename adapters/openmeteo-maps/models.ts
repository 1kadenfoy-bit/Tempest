// The models the app offers, with what each carries and the facts its info
// card shows (v8 05-ModelInfo; content from docs/05-data-sources.md).
//
// Checked Nov 16, 2026 against Open-Meteo's map files (latest.json of each)
// and the point API:
// - HRDPS (cmc_gem_hrdps): 2.5 km, 48 h hourly, profile on pressure levels.
// - RDPS (cmc_gem_rdps_10km): 10 km, 84 h hourly, profile on pressure levels.
// - GDPS (cmc_gem_gdps_15km): 15 km, 10 days; its profile is in a separate
//   file set (cmc_gem_gdps_15km_upper_level), every 3 hours.
// - ECMWF IFS (ecmwf_ifs): 9 km, 15 days; its surface values only. ECMWF
//   publishes its values by height at 25 km, in a separate file set
//   (ecmwf_ifs025: 1000, 925, 850, 700 and 600 hPa, every 3 hours; checked Jan 1,
//   2027, with temperature, humidity, height and wind at each).

//
// Added Dec 4, 2026 for Auto by area (docs/tasks/globe.md, task 6): the US
// and European models of the source catalogue (./catalogue.ts), read from the
// map files' latest.json and Open-Meteo's server code on Dec 3
// (docs/05-data-sources.md, "Models by region").
//
// Added Dec 18, 2026 at Kaden's request: HRDPS West (cmc_gem_hrdps_west in
// the map files, gem_hrdps_west in the point API), ECCC's 1 km model for
// western Canada. Read that day from its latest.json and meta.json and from
// Open-Meteo's server code (Sources/App/Gem/GemDomain.swift): 1 km, 48 h
// hourly, runs at 00 and 12 UTC ready about 6.5 h later, from ECCC's
// experimental server. Neither the map files nor the point API carry
// pressure levels for it (asked for 850 hPa: no values): its temperature by
// height is worked out from its own values 40 m above its ground (core/temperature/ground-profile.ts),
// and its wind above the ground is the one it publishes at 40, 80 and 120 m.

export type ModelId = 'hrdps' | 'hrdps-west' | 'rdps' | 'gdps' | 'ecmwf' | 'hrrr' | 'rrfs' | 'gfs' | 'icon-d2' | 'icon-eu' | 'icon';

export interface ModelSpec {
  id: ModelId;
  label: string;
  fullName: string;
  group: 'high' | 'global';
  /** Map-file model for the surface values (precipitation, 2 m, 10 m). */
  mapModel: string;
  /** Map-file model holding the pressure-level profile, when it differs. */
  profileMapModel?: string;
  /** The point API's name. */
  apiModel: string;
  gridKm: number;
  reachHours: number;
  runsPerDay: number;
  covers: string;
  /**
   * Publishes its profile (temperature, height and wind on pressure levels).
   * False: worked out from its values near its own ground instead (app/weather/near-ground.ts, app/data/near-ground.ts).
   */
  profile: boolean;
  strengths: string[];
  cautions: string[];
  source: string;
  link: string;
}

export const MODELS: Record<ModelId, ModelSpec> = {
  hrdps: {
    id: 'hrdps', label: 'HRDPS', fullName: 'High Resolution Deterministic Prediction System', group: 'high',
    mapModel: 'cmc_gem_hrdps', apiModel: 'gem_hrdps_continental', gridKm: 2.5, reachHours: 48, runsPerDay: 4, covers: 'Canada', profile: true,
    strengths: [
      'Avalanche Canada forecasters rate it the best short-term match to mountain terrain.',
      'Fine enough to separate valleys from ridges.',
    ],
    cautions: [
      'Under-forecast precipitation on 83% of winter precipitation days in a Fernie study: treat snow totals as a floor.',
      'Ends at 48 h. The next model in the chain takes over, and the seam is marked.',
    ],
    source: 'Environment and Climate Change Canada, through Open-Meteo. Attribution required.',
    link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps-datamart_en',
  },
  'hrdps-west': {
    id: 'hrdps-west', label: 'HRDPS West', fullName: 'High Resolution Deterministic Prediction System, West (1 km)', group: 'high',
    mapModel: 'cmc_gem_hrdps_west', apiModel: 'gem_hrdps_west', gridKm: 1, reachHours: 48, runsPerDay: 2, covers: 'Most of BC', profile: false,
    strengths: [
      'The sharpest model in the app: 1 km, fine enough to follow single ridges, valleys and inlets.',
      'At 1 km its own 2 m temperature and 10 m wind already follow the terrain closely.',
    ],
    cautions: [
      'Experimental: ECCC publishes it on its test server, so a run can be late or missing.',
      'It publishes no temperatures high in the air. The app works out how its temperature changes with height from its own values just above its ground within 40 km, then reads that at the real ground’s height. Above its highest ground that is an estimate.',
      'Two runs a day (00 and 12 UTC), each ready about 6.5 h later. Ends at 48 h.',
      'Not part of Auto: pick it by hand.',
    ],
    source: 'Environment and Climate Change Canada (experimental), through Open-Meteo. Attribution required.',
    link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps-datamart-alpha_en',
  },
  rdps: {
    id: 'rdps', label: 'RDPS', fullName: 'Regional Deterministic Prediction System', group: 'high',
    mapModel: 'cmc_gem_rdps_10km', apiModel: 'gem_regional', gridKm: 10, reachHours: 84, runsPerDay: 4, covers: 'North America', profile: true,
    strengths: ['Trends for days 2 to 3.5, from the same Canadian model family as HRDPS.'],
    cautions: [
      'At 10 km it handles terrain less well than HRDPS: ridges and valleys blur together.',
      'Ends at 84 h. GDPS takes over in the chain, and the seam is marked.',
    ],
    source: 'Environment and Climate Change Canada, through Open-Meteo. Attribution required.',
    link: 'https://avalanche.ca/blogs/gettingthemeteogram',
  },
  gdps: {
    id: 'gdps', label: 'GDPS', fullName: 'Global Deterministic Prediction System', group: 'global',
    mapModel: 'cmc_gem_gdps_15km', profileMapModel: 'cmc_gem_gdps_15km_upper_level', apiModel: 'gem_global', gridKm: 15, reachHours: 240, runsPerDay: 2, covers: 'The world',
    profile: true,
    strengths: ['Long-range planning to 10 days.', 'A cross-check on ECMWF.'],
    cautions: ['At 15 km mountain detail is coarse; use it for trends, not for one slope.', 'Its height profile comes every 3 hours.'],
    source: 'Environment and Climate Change Canada, through Open-Meteo. Attribution required.',
    link: 'https://avalanche.ca/blogs/gettingthemeteogram',
  },
  ecmwf: {
    id: 'ecmwf', label: 'ECMWF IFS', fullName: 'ECMWF Integrated Forecasting System (HRES)', group: 'global',
    mapModel: 'ecmwf_ifs', profileMapModel: 'ecmwf_ifs025', apiModel: 'ecmwf_ifs', gridKm: 9, reachHours: 360, runsPerDay: 4, covers: 'The world', profile: true,
    strengths: ['Strongest for days 3 to 10; the second-ranked model for BC after HRDPS.', 'Open since 1 Oct 2025 under CC BY 4.0.'],
    cautions: [
      'Its height data is on a 25 km grid, every 3 hours, with five levels below 4 km (1000, 925, 850, 700, 600 hPa), so temperature on the terrain is coarser.',
      'Rankings beyond the Canadian models are general guidance, not a BC verification.',
    ],
    source: 'European Centre for Medium-Range Weather Forecasts (CC BY 4.0), through Open-Meteo. Attribution required.',
    link: 'https://open-meteo.com/en/docs/ecmwf-api',
  },
  hrrr: {
    id: 'hrrr', label: 'HRRR', fullName: 'High-Resolution Rapid Refresh', group: 'high',
    mapModel: 'ncep_hrrr_conus', apiModel: 'gfs_hrrr', gridKm: 3, reachHours: 48, runsPerDay: 24, covers: 'The lower 48 states', profile: true,
    strengths: ['NOAA’s 3 km model for the lower 48 states, run every hour.', 'Fine enough to separate valleys from ridges.'],
    cautions: [
      'Most runs reach 18 h; the 00, 06, 12 and 18 Z runs reach 48 h. RRFS takes over where it ends, and the seam is marked.',
      'Its height data lacks the three lowest levels (1015, 985, 970 hPa).',
    ],
    source: 'NOAA National Centers for Environmental Prediction, through Open-Meteo. Public domain.',
    link: 'https://open-meteo.com/en/docs/gfs-api',
  },
  rrfs: {
    id: 'rrfs', label: 'RRFS', fullName: 'Rapid Refresh Forecast System', group: 'high',
    mapModel: 'ncep_rrfs_conus', apiModel: 'ncep_rrfs_conus', gridKm: 3, reachHours: 84, runsPerDay: 4, covers: 'The lower 48 states', profile: true,
    strengths: ['NAM’s successor: 3 km on HRRR’s grid, to 84 h.'],
    cautions: ['New: operational since Nov 3, 2026.', 'Ends at 84 h. GFS takes over in the chain, and the seam is marked.'],
    source: 'NOAA National Centers for Environmental Prediction, through Open-Meteo. Public domain.',
    link: 'https://open-meteo.com/en/docs/gfs-api',
  },
  gfs: {
    id: 'gfs', label: 'GFS', fullName: 'Global Forecast System', group: 'global',
    mapModel: 'ncep_gfs013', profileMapModel: 'ncep_gfs025', apiModel: 'gfs_global', gridKm: 13, reachHours: 384, runsPerDay: 4, covers: 'The world', profile: true,
    strengths: ['NOAA’s world model, to 16 days.'],
    cautions: ['At 13 km mountain detail is coarse; its height data is on a 25 km grid.'],
    source: 'NOAA National Centers for Environmental Prediction, through Open-Meteo. Public domain.',
    link: 'https://open-meteo.com/en/docs/gfs-api',
  },
  'icon-d2': {
    id: 'icon-d2', label: 'ICON-D2', fullName: 'ICON-D2 (Germany and the Alps)', group: 'high',
    mapModel: 'dwd_icon_d2', apiModel: 'icon_d2', gridKm: 2, reachHours: 48, runsPerDay: 8, covers: 'Germany, Switzerland, Austria and the Alps', profile: true,
    strengths: ['The German weather service’s 2 km model for the Alps.', 'Fine enough to separate valleys from ridges.'],
    cautions: [
      'Its height data keeps five levels below 4 km (1000, 950, 850, 700, 600 hPa), so temperature on the terrain is coarser.',
      'Ends at 48 h. ICON-EU takes over in the chain, and the seam is marked.',
    ],
    source: 'Deutscher Wetterdienst (CC BY 4.0), through Open-Meteo. Attribution required.',
    link: 'https://open-meteo.com/en/docs/dwd-api',
  },
  'icon-eu': {
    id: 'icon-eu', label: 'ICON-EU', fullName: 'ICON-EU (Europe)', group: 'high',
    mapModel: 'dwd_icon_eu', apiModel: 'icon_eu', gridKm: 7, reachHours: 120, runsPerDay: 8, covers: 'Europe', profile: true,
    strengths: ['The German weather service’s 7 km model for Europe, to 5 days.'],
    cautions: ['At 7 km ridges and valleys blur together.', 'Ends at 5 days. ICON takes over in the chain, and the seam is marked.'],
    source: 'Deutscher Wetterdienst (CC BY 4.0), through Open-Meteo. Attribution required.',
    link: 'https://open-meteo.com/en/docs/dwd-api',
  },
  icon: {
    id: 'icon', label: 'ICON', fullName: 'ICON (global)', group: 'global',
    mapModel: 'dwd_icon', apiModel: 'icon_global', gridKm: 13, reachHours: 180, runsPerDay: 4, covers: 'The world', profile: true,
    strengths: ['The German weather service’s world model, to 7.5 days.'],
    cautions: ['At 13 km mountain detail is coarse; use it for trends, not for one slope.'],
    source: 'Deutscher Wetterdienst (CC BY 4.0), through Open-Meteo. Attribution required.',
    link: 'https://open-meteo.com/en/docs/dwd-api',
  },
};

// The fallback chains (HRDPS, then RDPS, then GDPS over BC) are in the source
// catalogue (./catalogue.ts, CHAINS); the picker chooses one for the area.

export const modelForMapModel = (m: string): ModelSpec | undefined => Object.values(MODELS).find((x) => x.mapModel === m || x.profileMapModel === m);

/**
 * Who made the models Open-Meteo serves: their licence and the attribution
 * they ask for, for the credits. ECCC's licence follows the HRDPA adapter
 * (Open Government Licence – Canada); ECMWF's open data is CC BY 4.0.
 */
export const originators = {
  eccc: {
    id: 'eccc-models',
    name: 'Environment and Climate Change Canada',
    provides: 'HRDPS, HRDPS West, RDPS and GDPS forecast models',
    licence: 'Open Government Licence – Canada',
    attribution: 'Contains information from Environment and Climate Change Canada',
    link: 'https://eccc-msc.github.io/open-data/licence/readme_en/',
  },
  ecmwf: {
    id: 'ecmwf-models',
    name: 'European Centre for Medium-Range Weather Forecasts',
    provides: 'ECMWF IFS forecast model (open data)',
    licence: 'CC BY 4.0',
    attribution: 'Copyright © ECMWF',
    link: 'https://www.ecmwf.int/en/forecasts/datasets/open-data',
  },
  // The makers of the catalogue's US and European models (./catalogue.ts).
  // Open-Meteo's licence page (read Dec 3, 2026, from its website's source)
  // lists NOAA NCEP with a link to weather.gov's disclaimer (US government
  // work, public domain) and DWD under CC BY with a link to DWD's copyright
  // page, which asks for "Deutscher Wetterdienst" as the source.
  noaa: {
    id: 'noaa-models',
    name: 'NOAA National Centers for Environmental Prediction',
    provides: 'HRRR, RRFS and GFS forecast models (United States and the world)',
    licence: 'Public domain (US government work)',
    attribution: 'Forecast data from NOAA/NCEP',
    link: 'https://www.weather.gov/disclaimer',
  },
  dwd: {
    id: 'dwd-models',
    name: 'Deutscher Wetterdienst',
    provides: 'ICON-D2, ICON-EU and ICON forecast models (the Alps, Europe and the world)',
    licence: 'CC BY 4.0',
    attribution: 'Source: Deutscher Wetterdienst (DWD)',
    link: 'https://www.dwd.de/EN/service/copyright/copyright_node.html',
  },
} as const;
