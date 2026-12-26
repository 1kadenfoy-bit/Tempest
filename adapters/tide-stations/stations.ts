// Adapter: the tide stations that come with the app (public/tides/stations.bin,
// made by tools/tides/build-stations.mjs, December 2026): each place's tide
// waves, from which the app works out its tide on the phone, any day, without
// signal. The file is part of the app's own copy (public/sw.js).
import { WORLD } from '../../core/sources/area';
import { readStations, type TideStations } from '../../core/tide/stations';

export const source = {
  id: 'tide-stations',
  name: 'Tide stations (TICON-4 and NOAA)',
  provides: 'The Tides layer’s highs and lows, at 5,690 places',
  licence: 'TICON-4: CC BY 4.0; NOAA: public domain; gathered in the Neaps tide database (MIT)',
  attribution: 'TICON-4 (Hart-Davis, Dettmering and Seitz, 2025), CC BY 4.0; NOAA CO-OPS; gathered by the Neaps tide database',
  link: 'https://github.com/openwatersio/tide-database',
  kind: 'tide-stations',
  variables: ['tide height'],
  area: WORLD,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: true,
  terms: 'Worked out from past gauge readings. Not for navigation.',
} as const;

export async function fetchStations(base: string, fetchFn: typeof fetch = fetch): Promise<TideStations> {
  const res = await fetchFn(`${base}tides/stations.bin`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return readStations(await res.arrayBuffer());
}
