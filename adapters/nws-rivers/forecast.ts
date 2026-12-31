// Adapter: the US National Weather Service's river forecasts, and the past
// three days of every US gauge (US Geological Survey), copied for the app by
// the station helper (tools/rivers/relay-us.mjs) into small files on the branch
// "station-data": a map of rivers would otherwise ask for them one by one.
//
// Checked Dec 31, 2026: the River Forecast Centers issue once a day or more, in
// steps of an hour to six, three to ten days ahead, with no lower and upper
// bound. The Weather Service forecasts the level at some places without a flow:
// those are left out.
import type { FlowForecast } from '../../core/rivers/gauges';
import { US } from '../../core/sources/areas';
import { fetchForecast, fetchPast } from '../bc-river-forecast/forecast';
import { BASE } from '../station-relay/relay';

export const source = {
  id: 'nws-rivers',
  name: 'River forecasts (US National Weather Service)',
  provides: 'How the flows at US river gauges go on, 3 to 10 days ahead, on the Rivers layer',
  baseUrl: BASE,
  licence: 'Public domain (US Government)',
  attribution: 'River forecasts: NOAA National Weather Service, River Forecast Centers',
  link: 'https://water.noaa.gov/',
  kind: 'river-forecast',
  variables: ['river flow'],
  area: US,
  time: { kind: 'forecast', reachHours: 240, stepMinutes: 360, perDay: 1 },
  gridKm: null,
  offline: false,
  terms: 'Not a flood warning: those are on the Weather Service’s own page.',
} as const;

export const fetchUsForecast = (fetchFn: typeof fetch = fetch): Promise<Map<string, FlowForecast>> => fetchForecast(fetchFn, 'forecast-us');
/** The past three days of a state's gauges (its two letters). */
export const fetchUsPast = fetchPast;
