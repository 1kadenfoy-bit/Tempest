// Adapter: the files that come with the app for the Rivers layer
// (tools/rivers/build.mjs and lines.mjs, December 30, 2026): BC's gauges with their record,
// and one tile file with the rivers as lines and the rapids as points.
import { BC } from '../../core/sources/areas';
import type { RiverGauge } from '../../core/rivers/gauges';
import { arr, obj } from '../read-json';

export const source = {
  id: 'river-lines',
  name: 'River lines (BC Freshwater Atlas, GEOGLOWS)',
  provides: 'The rivers of BC as lines, and the land each drains, on the Rivers layer',
  licence: 'Open Government Licence – British Columbia; CC BY-SA 4.0',
  attribution: 'Contains information licensed under the Open Government Licence – British Columbia (Freshwater Atlas). Land each river drains: GEOGLOWS v2 (TDX-Hydro, NGA), CC BY-SA 4.0',
  link: 'https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network',
  kind: 'river-lines',
  variables: ['rivers'],
  area: BC,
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

/** The tile file's place in the app, its layers and its zooms. */
export const TILES = { file: 'rivers/rivers.pmtiles', rivers: 'rivers', rapids: 'rapids', minZoom: 4, maxZoom: 10 } as const;

export async function fetchGauges(base: string, fetchFn: typeof fetch = fetch): Promise<RiverGauge[]> {
  const res = await fetchFn(`${base}rivers/gauges.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const gauges = arr(obj(await res.json()).gauges) as RiverGauge[];
  if (!gauges.length) throw new Error('no river gauges in the file');
  return gauges;
}
