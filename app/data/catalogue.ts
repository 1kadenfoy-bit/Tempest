// The source catalogue (Data rule 4; docs/03-architecture.md, "The
// resolver"): every source the app reads, as each declares itself next to its
// licence and attribution, and the model chains. The picker
// (core/sources/catalogue.ts) reads only this. A new adapter adds its
// `source` here (a unit test checks that every adapter folder is listed).
import { MIN_COVER, pick, pickModels, type Catalogue, type ModelChain, type SourceEntry } from '../../core/sources/catalogue';
import { WORLD, areaContains, coverage, type Box } from '../../core/sources/area';
import { BC, CANADA, CANADA_AND_US } from '../../core/sources/areas';
import { CHAINS, modelEntries } from '../../adapters/openmeteo-maps/catalogue';
import { MODELS, type ModelId } from '../../adapters/openmeteo-maps/models';
import { source as openMeteoMaps } from '../../adapters/openmeteo-maps/run-metadata';
import { source as openMeteoApi } from '../../adapters/openmeteo-api/point-series';
import { source as ecccHrdpa } from '../../adapters/eccc-geomet/hrdpa';
import { source as usRain } from '../../adapters/nws-rfc-precip/observed';
import { source as nohrscSnow } from '../../adapters/nohrsc-snow/snow';
import { source as ecccCaldas } from '../../adapters/eccc-geomet/caldas';
import { currentSource as ecccCurrents, levelSource as ecccSeaLevel } from '../../adapters/eccc-geomet/sea';
import { coastalSource as ecccCoastalWaves, globalSource as ecccGlobalWaves } from '../../adapters/eccc-geomet/waves';
import { source as openMeteoWaves } from '../../adapters/openmeteo-maps/waves';
import { source as ecccGauges } from '../../adapters/eccc-hydrometric/gauges';
import { source as riverForecast } from '../../adapters/bc-river-forecast/forecast';
import { source as nwsRivers } from '../../adapters/nws-rivers/forecast';
import { source as usgsRivers } from '../../adapters/usgs-rivers/flows';
import { rapidsSource, source as riverLines, usRapidsSource } from '../../adapters/river-lines/lines';
import { source as tideStations } from '../../adapters/tide-stations/stations';
import { source as ecccAlerts } from '../../adapters/eccc-alerts/alerts';
import { source as nwsAlerts } from '../../adapters/nws-alerts/alerts';
import { source as ecccRadar } from '../../adapters/eccc-radar/radar';
import { source as avalancheCanada } from '../../adapters/avalanche-canada/forecasts';
import { source as avalancheMin } from '../../adapters/avalanche-canada/min';
import { source as avalancheMcr } from '../../adapters/avalanche-canada/mcr';
import { source as avalancheSpaw } from '../../adapters/avalanche-canada/spaw';
import { source as avalancheIncidents } from '../../adapters/avalanche-canada/incidents';
import { source as avalancheAtes } from '../../adapters/avalanche-canada/ates';
import { source as avalancheOrg } from '../../adapters/avalanche-org/forecasts';
import { source as bcGeonames } from '../../adapters/bc-geonames/geonames';
import { source as worldGeonames } from '../../adapters/openmeteo-geocoding/geocoding';
import { source as ecccSwob } from '../../adapters/eccc-swob/swob';
import { source as avcanWeather } from '../../adapters/avcan-weather/stations';
import { sources as madis } from '../../adapters/noaa-madis/madis';
import { source as nwsStations } from '../../adapters/nws-stations/nws';
import { source as snotel } from '../../adapters/usda-snotel/snotel';
import { source as chsGauges } from '../../adapters/chs-gauges/gauges';
import { source as noaaGauges } from '../../adapters/noaa-gauges/gauges';
import { source as geosphere } from '../../adapters/geosphere-tawes/tawes';
import { sources as relayed } from '../../adapters/station-relay/relay';
import { source as drivebcCameras } from '../../adapters/drivebc-cameras/drivebc';
import { source as resortCameras } from '../../adapters/resort-cameras/resorts';
import { sources as copiedCameras } from '../../adapters/camera-relay/relay';
import { source as ecccRaqdps } from '../../adapters/eccc-geomet/raqdps';
import { source as ecccAqhi } from '../../adapters/eccc-aqhi/aqhi';
import { source as airnowAqi } from '../../adapters/airnow-aqi/aqi';
import { source as nifcWildfire } from '../../adapters/nifc-wildfire/fires';
import { source as bcWildfire } from '../../adapters/bc-wildfire/fires';
import { source as openMeteoAir } from '../../adapters/openmeteo-air/cams';
import { source as openMeteoOcean } from '../../adapters/openmeteo-maps/ocean';
import { source as openMeteoUv } from '../../adapters/openmeteo-maps/uv';
import { source as gedtm30 } from '../../adapters/gedtm30/heights';
import { source as mrlcLandCover } from '../../adapters/mrlc-landcover/landcover';
import { source as nrcanLandCover } from '../../adapters/nrcan-landcover/landcover';
import { PUBLISHERS } from '../../core/routes/hike-files';
import { terrainSource } from '../map/terrain-source';
import { BASEMAP_ATTRIBUTION, linkIn, plainText } from '../sources/credits';

/** Every adapter's own declaration. */
export const ADAPTER_SOURCES: readonly SourceEntry[] = [
  openMeteoMaps, openMeteoApi, ecccHrdpa, usRain, ecccCaldas, nohrscSnow, tideStations, ecccSeaLevel, ecccCurrents, openMeteoOcean, ecccGauges, ecccCoastalWaves, openMeteoWaves, ecccGlobalWaves, riverForecast, usgsRivers, nwsRivers, riverLines, rapidsSource, usRapidsSource, ecccAlerts, nwsAlerts, ecccRadar, ecccSwob, avcanWeather,
  ...relayed, chsGauges, noaaGauges, nwsStations, ...madis, snotel, geosphere, drivebcCameras, resortCameras, ...copiedCameras, avalancheCanada, avalancheMin,
  avalancheMcr, avalancheSpaw, avalancheIncidents,
  avalancheAtes, avalancheOrg, ecccRaqdps, ecccAqhi, airnowAqi, openMeteoAir, openMeteoUv, bcWildfire, nifcWildfire, bcGeonames, worldGeonames, gedtm30, nrcanLandCover, mrlcLandCover,
];

/**
 * Sources without an adapter: files the app or the map reads directly. Their
 * licences are those their own files and code carry (app/map/satellite.ts,
 * tools/build-zones.mjs, app/map/terrain-source.ts, the base map's manifest).
 */
export const OTHER_SOURCES: readonly SourceEntry[] = [
  {
    id: 'mapterhorn', name: terrainSource.name, kind: 'terrain', variables: ['ground height'], area: WORLD,
    time: { kind: 'fixed' }, gridKm: null, offline: terrainSource.offline,
    licence: terrainSource.licence, attribution: plainText(terrainSource.attribution), link: terrainSource.link,
  },
  {
    id: 'basemap', name: 'Protomaps base map (BC files)', kind: 'basemap', variables: ['roads', 'places', 'water', 'land cover'], area: BC,
    time: { kind: 'fixed' }, gridKm: null, offline: true,
    licence: 'OpenStreetMap data: Open Database Licence (ODbL)', attribution: plainText(BASEMAP_ATTRIBUTION),
    link: linkIn(BASEMAP_ATTRIBUTION, 'openstreetmap') ?? 'https://openstreetmap.org/copyright',
  },
  {
    // The same map data for the whole globe, from Protomaps' servers (app/map/hosted-map.ts, task 5).
    // Protomaps' terms forbid keeping copies of what it serves, so saved areas keep our own BC files.
    id: 'protomaps-hosted', name: 'Protomaps hosted map', kind: 'basemap', variables: ['roads', 'places', 'water', 'land cover'], area: WORLD,
    time: { kind: 'fixed' }, gridKm: null, offline: false,
    licence: 'OpenStreetMap data: Open Database Licence (ODbL); free for non-commercial use with a key', attribution: plainText(BASEMAP_ATTRIBUTION),
    link: 'https://protomaps.com/api',
  },
  {
    id: 'bc-terrain-zones', name: 'BC biogeoclimatic zones (forest, parkland, alpine)', kind: 'terrain-zones', variables: ['terrain zones'], area: BC,
    time: { kind: 'fixed' }, gridKm: 0.3, offline: true,
    licence: 'Open Government Licence – British Columbia', attribution: 'Contains information licensed under the Open Government Licence – British Columbia (BEC zones, DataBC)',
    link: 'https://catalogue.data.gov.bc.ca/dataset/bec-map',
  },
  {
    // Where the trees stop in Avalanche Canada's forecast areas and the US avalanche zones, for the avalanche bands (public/avalanche/treeline.json, tools/build-treeline.mjs).
    id: 'esa-worldcover', name: 'ESA WorldCover tree cover (avalanche bands)', kind: 'terrain-zones', variables: ['tree cover'], area: CANADA_AND_US,
    time: { kind: 'fixed' }, gridKm: 5, offline: true,
    licence: 'CC BY 4.0', attribution: '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',
    link: 'https://esa-worldcover.org',
  },
  {
    // Each tree's place and height for the 3D trees around The Black Tusk (public/trees, tools/build-trees.mjs).
    id: 'meta-canopy-height', name: 'Meta and WRI tree heights (3D trees, The Black Tusk)', kind: 'terrain-zones', variables: ['tree heights'], area: BC,
    time: { kind: 'fixed' }, gridKm: 0.001, offline: false,
    licence: 'CC BY 4.0', attribution: 'Meta and World Resources Institute (WRI) 2026, High Resolution Canopy Height Maps version 2 (CHMv2); source imagery © 2016 Vantor',
    link: 'https://registry.opendata.aws/dataforgood-fb-forestsv2/',
  },
  {
    // Which landscape each part of Canada belongs to (public/landscape/regions.bin, tools/build-landscapes.mjs).
    id: 'resolve-ecoregions', name: 'RESOLVE Ecoregions 2017 (3D landscapes)', kind: 'terrain-zones', variables: ['ecoregions'], area: CANADA,
    time: { kind: 'fixed' }, gridKm: 11, offline: false,
    licence: 'CC BY 4.0', attribution: '© RESOLVE, Ecoregions 2017 (CC BY 4.0), sorted into seven landscapes',
    link: 'https://ecoregions.appspot.com',
  },
  {
    // Runs, lifts and resorts for the Ski resorts switch (public/ski/, tools/build-ski.mjs).
    id: 'openskimap', name: 'OpenSkiMap ski resorts', kind: 'basemap', variables: ['ski runs', 'ski lifts'], area: WORLD,
    time: { kind: 'fixed' }, gridKm: null, offline: true,
    licence: 'OpenStreetMap data: Open Database Licence (ODbL)', attribution: '© OpenStreetMap contributors, gathered by OpenSkiMap.org',
    link: 'https://openskimap.org',
  },
  {
    // The hikes in Find (public/hikes/, tools/hikes/build.mjs): worked out from the map's trails.
    id: 'openstreetmap-hikes', name: 'OpenStreetMap hikes in Canada', kind: 'basemap', variables: ['hikes'], area: CANADA,
    time: { kind: 'fixed' }, gridKm: null, offline: true,
    licence: 'OpenStreetMap data: Open Database Licence (ODbL)', attribution: '© OpenStreetMap contributors, cut by Geofabrik',
    link: 'https://www.openstreetmap.org/copyright',
  },
  // Who names and rates them.
  ...Object.entries(PUBLISHERS).map(([id, p]): SourceEntry => ({
    id: `trails-${id}`, name: `${p.name} trails`, kind: 'basemap', variables: ['hikes'], area: CANADA,
    time: { kind: 'fixed' }, gridKm: null, offline: true,
    licence: p.licence, attribution: `Contains trails published by ${p.name}, under the ${p.licence}`, link: p.link,
  })),
  {
    id: 'sentinel-2-cloudless', name: 'Sentinel-2 cloudless (EOX)', kind: 'satellite', variables: ['satellite picture'], area: WORLD,
    time: { kind: 'fixed' }, gridKm: 0.01, offline: false,
    licence: 'CC BY-NC-SA 4.0', attribution: 'Sentinel-2 cloudless by EOX; contains modified Copernicus Sentinel data',
    link: 'https://s2maps.eu',
  },
];

/** Air quality's models: ECCC's where it reaches, CAMS everywhere else. */
const AIR_CHAINS: ModelChain[] = [
  { id: 'air-north-america', name: 'North America', models: [ecccRaqdps.id], priority: 0 },
  { id: 'air-world', name: 'World', models: [openMeteoAir.id], priority: 9, world: true },
];

let held: Catalogue | null = null;
/** The whole catalogue (model outlines are read on first use). */
export function catalogue(): Catalogue {
  return (held ??= { sources: [...modelEntries(), ...ADAPTER_SOURCES, ...OTHER_SOURCES], chains: [...CHAINS, ...AIR_CHAINS] });
}

/**
 * BC: the box Auto starts with until the map first comes to rest; from then
 * on it asks with the box on screen. (Until Dec 4, task 8, the weather colours
 * were also drawn inside this box only; now they cover the whole screen.)
 */
export const WEATHER_BOX: Box = [-139.1, 48.2, -114, 60];

const toIds = (list: SourceEntry[]): ModelId[] => list.map((s) => s.id).filter((id): id is ModelId => id in MODELS);

/**
 * The models Auto hands over between for a box on the map (task 6), as the
 * app's model ids: the sharpest model that holds the box (all but a sliver,
 * MIN_COVER) leads its chain; the world model comes last. `keep`: the model
 * that led last time keeps the lead while it still holds the box, so nothing
 * flickers while panning. Over BC: HRDPS, then RDPS, then GDPS.
 */
export function autoChain(box: Box = WEATHER_BOX, keep?: string): ModelId[] {
  return toIds(pickModels(catalogue(), { where: { box }, ...(keep ? { keep } : {}) }));
}

/** The models Auto hands over between at one place (the pin). */
export function chainAt(lon: number, lat: number): ModelId[] {
  return toIds(pickModels(catalogue(), { where: { lon, lat } }));
}

const entry = (id: string) => catalogue().sources.find((s) => s.kind === 'model' && s.id === id);

/** Whether a model's area holds the box (all but a sliver): a model chosen by hand stands only where it does. */
export function modelCovers(id: string, box: Box): boolean {
  const s = entry(id);
  return !!s && coverage(s.area, box) >= MIN_COVER;
}

/** Whether a model's area holds a place. */
export function modelCoversAt(id: string, lon: number, lat: number): boolean {
  const s = entry(id);
  return !!s && areaContains(s.area, lon, lat);
}

/**
 * The models a saved area keeps (task 6: "a saved area saves its own
 * region's models"): the first two regional models of the area's chain, so
 * "Model end" is the end of the second. Over BC: HRDPS, then RDPS, as before.
 * World models are not saved (10 days of a coarse model would mostly add
 * size; GDPS's saved steps do not match, Nov 26). `usable`: drops models
 * whose run is missing or too old.
 */
export function saveChain(box: Box, usable: (m: ModelId) => boolean = () => true): ModelId[] {
  return autoChain(box).filter((m) => !worldModel(m) && usable(m)).slice(0, 2);
}

/** A model whose area is the whole Earth (GDPS, GFS, ICON; ECMWF IFS, which is in no chain, too). */
export const worldModel = (m: string): boolean => m === 'ecmwf' || !!entry(m)?.area.world;

/**
 * The model menu's models for a chain (task 6: "the models that cover the
 * screen"): the chain's own, with ECMWF IFS (the world, precipitation only)
 * before the world model, as v8 04 lists them. Over BC: HRDPS, RDPS, ECMWF
 * IFS, GDPS, as before.
 */
export function menuModels(chain: readonly ModelId[]): ModelId[] {
  const world = chain.filter((m) => m === 'gdps');
  return [...chain.filter((m) => m !== 'gdps' && m !== 'ecmwf'), 'ecmwf', ...world];
}

export { pick };
