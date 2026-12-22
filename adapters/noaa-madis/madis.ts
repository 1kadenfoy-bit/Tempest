// Adapter: North America's weather stations from NOAA's MADIS, which gathers
// industry networks (ski areas, avalanche centres, mines, railways, power
// companies, fire weather stations, state highways, farms) and people's home
// stations (the Citizen Weather Observer Program). Kaden, Dec 22, 2026: "add
// home stations but make their icon unique so I know it's less reliable";
// "official would be any industry used station".
//
// Checked Dec 22, 2026:
// - The public file (madis-data.ncep.noaa.gov, madisPublic1/data/LDAD/mesonet/
//   netCDF, one an hour, 33 MB) sends no CORS header and is far too big for a
//   phone: the station helper reads it and files each station's newest reading
//   by place (`latest/`, adapters/station-relay/relay.ts), without the values
//   that failed MADIS's checks.
// - The past two days come from the National Weather Service, which carries the
//   same stations under the same ids, home stations in Canada too
//   (adapters/nws-stations/nws.ts, asked when a station is opened).
// - Terms (madis.ncep.noaa.gov/madis_restrictions.shtml): "Public - Full
//   distribution" providers only (the helper leaves the others out); tell NOAA
//   before showing the data; name the source, and give NOAA's disclaimer.
import type { StationLatest } from '../../core/stations/stations';
import { NORTH_AMERICA } from '../../core/sources/areas';
import type { LatestRow } from '../station-relay/relay';

export const source = {
  id: 'noaa-madis',
  name: 'Industry weather stations (NOAA MADIS)',
  publisher: 'the National Weather Service',
  provides: 'Measured temperature and wind at ski areas, mines, railways, power lines, highways and fire weather stations across North America',
  licence: 'NOAA MADIS, public distribution; NOAA’s disclaimer shown with each station',
  attribution: 'Weather station data gathered by NOAA MADIS',
  link: 'https://madis.ncep.noaa.gov',
  kind: 'stations',
  variables: ['air temperature', 'wind', 'gusts', 'humidity'],
  area: NORTH_AMERICA,
  time: { kind: 'observed', stepMinutes: 60 },
  gridKm: null,
  offline: false,
} as const;

export const home = {
  ...source,
  id: 'home-stations',
  name: 'Home weather stations (Citizen Weather Observer Program)',
  provides: 'Temperature, wind and precipitation from people’s own weather stations across North America, less reliable than official ones',
  attribution: 'Home weather stations of the Citizen Weather Observer Program, gathered by NOAA MADIS',
  variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity'],
} as const;

export const sources = [source, home] as const;

/** NOAA's words, asked for beside the data. */
export const DISCLAIMER = 'NOAA and its data providers disclaim liability of any kind whatsoever, including, without limitation, liability for quality, performance, merchantability and fitness for a particular purpose arising out of the use or inability to use the data.';

/** How MADIS names the home stations' network. */
export const HOME_NETWORK = 'APRSWXNET';

/** A station from the helper's list, under its own source: home stations apart from the rest. */
export function station(row: LatestRow, name: string): StationLatest {
  const from = row.network === HOME_NETWORK ? home : source;
  return {
    station: {
      id: `${from.id}:${row.id}`, name, provider: from === home ? 'Home station' : row.network, sourceId: from.id, lat: row.lat, lon: row.lon,
      elevation: row.elevation, attribution: from.attribution, link: `https://www.weather.gov/wrh/timeseries?site=${encodeURIComponent(row.id)}`,
    },
    latest: row.reading,
  };
}
