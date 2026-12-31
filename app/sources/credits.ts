// The credits registry: every source the app reads, with its licence,
// attribution and link, taken from the metadata each adapter carries. The
// credits list in app settings is generated from this; nothing is typed in
// the UI. A new adapter adds its `source` here (a unit test checks that
// every adapter folder is listed).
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
import { originators } from '../../adapters/openmeteo-maps/models';
import { terrainSource } from '../map/terrain-source';
import { renderer } from '../../render/openmeteo-starter/about';

export type CreditGroup = 'Weather data' | 'Base map and terrain' | 'Software';

export interface Credit {
  id: string;
  group: CreditGroup;
  name: string;
  /** What the app uses it for. */
  provides: string;
  licence: string;
  /** Plain text, as the source asks to be credited. */
  attribution: string;
  link: string;
  /** Extra terms the source sets, when it has them. */
  terms?: string | undefined;
}

/** Attribution strings that carry links (map sources) as plain text. */
export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&copy;/g, '©').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/** The link in an attribution string whose address contains `host` (or the first link), if any. */
export function linkIn(html: string, host = ''): string | null {
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!);
  return links.find((l) => l.includes(host)) ?? links[0] ?? null;
}

/** The base map files' attribution, as tools/build-basemap.mjs writes it into the manifest. */
export const BASEMAP_ATTRIBUTION = '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>';

/** Every credit, in the order the list shows them. `basemapAttribution` comes from the base map's manifest. */
export function credits(basemapAttribution: string = BASEMAP_ATTRIBUTION): Credit[] {
  const adapter = (s: { id: string; name: string; provides: string; licence: string; attribution: string; link: string; terms?: string }): Credit => ({
    id: s.id, group: 'Weather data', name: s.name, provides: s.provides, licence: s.licence, attribution: s.attribution, link: s.link, terms: s.terms,
  });
  return [
    adapter(openMeteoMaps),
    adapter(openMeteoApi),
    adapter(ecccHrdpa),
    adapter(ecccCaldas),
    adapter(usRain),
    adapter(nohrscSnow),
    adapter(tideStations),
    adapter(ecccSeaLevel),
    adapter(ecccCurrents),
    adapter(openMeteoOcean),
    adapter(ecccGauges),
    adapter(ecccCoastalWaves),
    adapter(openMeteoWaves),
    adapter(ecccGlobalWaves),
    adapter(riverForecast),
    adapter(usgsRivers),
    adapter(nwsRivers),
    adapter(riverLines),
    adapter(rapidsSource),
    adapter(usRapidsSource),
    adapter(ecccAlerts),
    adapter(nwsAlerts),
    adapter(ecccRadar),
    adapter(ecccSwob),
    adapter(avcanWeather),
    ...relayed.map(adapter),
    adapter(chsGauges),
    adapter(noaaGauges),
    adapter(nwsStations),
    ...madis.map(adapter),
    adapter(snotel),
    adapter(geosphere),
    adapter(drivebcCameras),
    adapter(resortCameras),
    ...copiedCameras.map(adapter),
    adapter(avalancheCanada),
    adapter(avalancheMin),
    adapter(avalancheMcr),
    adapter(avalancheSpaw),
    adapter(avalancheIncidents),
    adapter(avalancheAtes),
    adapter(avalancheOrg),
    adapter(ecccRaqdps),
    adapter(ecccAqhi),
    adapter(airnowAqi),
    adapter(openMeteoAir),
    adapter(openMeteoUv),
    adapter(bcWildfire),
    adapter(nifcWildfire),
    ...Object.values(originators).map((o) => ({ ...o, group: 'Weather data' as const })),
    {
      id: 'basemap', group: 'Base map and terrain', name: 'Protomaps base map',
      provides: 'Roads, places, water and land cover',
      licence: 'OpenStreetMap data: Open Database Licence (ODbL)',
      attribution: plainText(basemapAttribution),
      link: linkIn(basemapAttribution, 'openstreetmap') ?? 'https://openstreetmap.org/copyright',
    },
    {
      id: terrainSource.id, group: 'Base map and terrain', name: terrainSource.name,
      provides: 'Hillshade, contours and ground heights',
      licence: terrainSource.licence, attribution: plainText(terrainSource.attribution), link: terrainSource.link,
    },
    { ...adapter(gedtm30), group: 'Base map and terrain' },
    { ...adapter(nrcanLandCover), group: 'Base map and terrain' },
    { ...adapter(mrlcLandCover), group: 'Base map and terrain' },
    {
      id: 'resolve-ecoregions', group: 'Base map and terrain', name: 'RESOLVE Ecoregions 2017',
      provides: 'Which of the 3D landscapes each part of Canada belongs to',
      licence: 'CC BY 4.0', attribution: '© RESOLVE, Ecoregions 2017 (CC BY 4.0), sorted into seven landscapes', link: 'https://ecoregions.appspot.com',
    },
    {
      id: 'openskimap', group: 'Base map and terrain', name: 'OpenSkiMap',
      provides: 'Ski runs, lifts and resorts',
      licence: 'OpenStreetMap data: Open Database Licence (ODbL)',
      attribution: '© OpenStreetMap contributors, gathered by OpenSkiMap.org', link: 'https://openskimap.org',
    },
    { ...adapter(bcGeonames), group: 'Base map and terrain' },
    { ...adapter(worldGeonames), group: 'Base map and terrain' },
    {
      id: 'openmeteo-starter', group: 'Software', name: renderer.name,
      provides: 'Reads the weather model files',
      licence: renderer.licence, attribution: `${renderer.name} ${renderer.version}`, link: renderer.link,
    },
  ];
}
