// Adapter: the files that come with the app for the Rivers layer
// (tools/rivers/build.mjs and lines.mjs, December 30, 2026; canada.mjs and
// usa.mjs, December 31, 2026): Canada's gauges and the United States' with
// their record, and three tile files with the rivers as lines: BC's with its
// rapids as points, the rest of Canada's, and the United States'.
import { BC, CANADA_AND_US, US } from '../../core/sources/areas';
import type { RiverGauge } from '../../core/rivers/gauges';
import { arr, obj } from '../read-json';

export const source = {
  id: 'river-lines',
  name: 'River lines (BC Freshwater Atlas, OpenStreetMap, GEOGLOWS)',
  provides: 'The rivers of Canada and the US as lines, and the land each drains, on the Rivers layer',
  licence: 'Open Government Licence – British Columbia; ODbL; CC BY-SA 4.0',
  attribution: 'Contains information licensed under the Open Government Licence – British Columbia (Freshwater Atlas). Rivers outside BC: © OpenStreetMap contributors, through Protomaps. Land each river drains outside BC, and the flow it yields: GEOGLOWS v2 (TDX-Hydro, NGA), CC BY-SA 4.0',
  link: 'https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network',
  kind: 'river-lines',
  variables: ['rivers'],
  area: CANADA_AND_US,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: true,
} as const;
export const rapidsSource = {
  id: 'bc-rapids',
  name: 'Rapids (BC Freshwater Atlas)',
  provides: 'Where rapids are on record in BC, and the official names of a few',
  licence: 'Open Government Licence – British Columbia',
  attribution: 'Contains information licensed under the Open Government Licence – British Columbia (Freshwater Atlas, BC Geographical Names)',
  link: 'https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-obstructions',
  kind: 'river-lines',
  variables: ['rapids'],
  area: BC,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: true,
} as const;
export const usRapidsSource = {
  id: 'us-rapids',
  name: 'Rapids (US Geological Survey, OpenStreetMap)',
  provides: 'Where rapids are on record in the US, with a name or class where one is told',
  licence: 'Public domain; ODbL',
  attribution: 'National Hydrography Dataset, US Geological Survey. © OpenStreetMap contributors',
  link: 'https://www.usgs.gov/national-hydrography/national-hydrography-dataset',
  kind: 'river-lines',
  variables: ['rapids'],
  area: US,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: true,
} as const;

/** The tile files' places in the app, their layers and their zooms. */
export const TILES = { files: ['rivers/usa.pmtiles', 'rivers/canada.pmtiles', 'rivers/rivers.pmtiles'], rivers: 'rivers', rapids: 'rapids', minZoom: 4, maxZoom: 10 } as const;

async function gaugesOf(url: string, fetchFn: typeof fetch): Promise<{ gauges: RiverGauge[]; after: unknown }> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const file = obj(await res.json()), gauges = arr(file.gauges) as RiverGauge[];
  if (!gauges.length) throw new Error('no river gauges in the file');
  return { gauges, after: file.after };
}
export const fetchGauges = async (base: string, fetchFn: typeof fetch = fetch): Promise<RiverGauge[]> => (await gaugesOf(`${base}rivers/gauges.json`, fetchFn)).gauges;
/** The United States' gauges. The lines name a gauge by its number, counted on from Canada's `after` gauges. */
export async function fetchUsGauges(base: string, canada: number, fetchFn: typeof fetch = fetch): Promise<RiverGauge[]> {
  const { gauges, after } = await gaugesOf(`${base}rivers/gauges-us.json`, fetchFn);
  if (after !== canada) throw new Error(`the US river gauges follow ${String(after)} of Canada's, not ${canada}`);
  return gauges;
}
