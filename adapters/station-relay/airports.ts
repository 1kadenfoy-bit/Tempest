// Airport weather reports (METAR) outside Canada and the US, copied by the
// station helper from the Aviation Weather Center's file of the world's newest
// reports (https://aviationweather.gov/data/cache/metars.cache.csv.gz, about
// 5,000 airports, renewed every minute; read Dec 21, 2026). Canada's and the
// US's are read at their own weather services. The files are read in relay.ts.
import { WORLD } from '../../core/sources/area';

export const source = {
  id: 'airports',
  name: 'Airport weather reports (METAR)',
  publisher: 'the station helper',
  provides: 'Measured temperature and wind at airports outside Canada and the US',
  licence: 'US government work, public domain',
  attribution: 'Airport reports from the Aviation Weather Center (NOAA / National Weather Service)',
  link: 'https://aviationweather.gov',
  kind: 'stations',
  variables: ['air temperature', 'wind', 'gusts', 'humidity', 'visibility'],
  area: WORLD,
  time: { kind: 'observed', stepMinutes: 60 },
  gridKm: null,
  offline: false,
} as const;
