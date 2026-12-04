// The source catalogue (Data rule 4; docs/03-architecture.md, "The
// resolver"): every source the app reads, as each declares itself next to its
// licence and attribution, and the model chains. The picker
// (core/sources/catalogue.ts) reads only this. A new adapter adds its
// `source` here (a unit test checks that every adapter folder is listed).
import { pick, pickModels, type Catalogue, type ModelChain, type SourceEntry } from '../../core/sources/catalogue';
import { WORLD, type Box } from '../../core/sources/area';
import { BC } from '../../core/sources/areas';
import { CHAINS, modelEntries } from '../../adapters/openmeteo-maps/catalogue';
import { MODELS, type ModelId } from '../../adapters/openmeteo-maps/models';
import { source as openMeteoMaps } from '../../adapters/openmeteo-maps/run-metadata';
import { source as openMeteoApi } from '../../adapters/openmeteo-api/point-series';
import { source as ecccHrdpa } from '../../adapters/eccc-geomet/hrdpa';
import { source as ecccAlerts } from '../../adapters/eccc-alerts/alerts';
import { source as ecccRadar } from '../../adapters/eccc-radar/radar';
import { source as avalancheCanada } from '../../adapters/avalanche-canada/forecasts';
import { source as avalancheMin } from '../../adapters/avalanche-canada/min';
import { source as avalancheAtes } from '../../adapters/avalanche-canada/ates';
import { source as bcGeonames } from '../../adapters/bc-geonames/geonames';
import { source as ecccSwob } from '../../adapters/eccc-swob/swob';
import { source as avcanWeather } from '../../adapters/avcan-weather/stations';
import { source as ecccRaqdps } from '../../adapters/eccc-geomet/raqdps';
import { source as ecccAqhi } from '../../adapters/eccc-aqhi/aqhi';
import { source as bcWildfire } from '../../adapters/bc-wildfire/fires';
import { source as openMeteoAir } from '../../adapters/openmeteo-air/cams';
import { terrainSource } from '../map/terrain-source';
import { BASEMAP_ATTRIBUTION, linkIn, plainText } from '../sources/credits';

/** Every adapter's own declaration. */
export const ADAPTER_SOURCES: readonly SourceEntry[] = [
  openMeteoMaps, openMeteoApi, ecccHrdpa, ecccAlerts, ecccRadar, ecccSwob, avcanWeather, avalancheCanada, avalancheMin,
  avalancheAtes, ecccRaqdps, ecccAqhi, openMeteoAir, bcWildfire, bcGeonames,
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
    id: 'sentinel-2-cloudless', name: 'Sentinel-2 cloudless (EOX)', kind: 'satellite', variables: ['satellite picture'], area: BC,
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
 * The weather's area while the map is held to BC (app/weather/fills.ts's
 * BC_BOX; core/search/search.ts has the same). Auto by area (task 6) asks
 * with the box on screen instead.
 */
export const WEATHER_BOX: Box = [-139.1, 48.2, -114, 60];

/**
 * The models Auto hands over between for an area, as the app's model ids:
 * the picker's chain, keeping only the models the app shows today. Over BC
 * this is HRDPS, then RDPS, then GDPS, as before the catalogue.
 */
export function autoChain(box: Box = WEATHER_BOX): ModelId[] {
  return pickModels(catalogue(), { where: { box } }).map((s) => s.id).filter((id): id is ModelId => id in MODELS);
}

export { pick };
