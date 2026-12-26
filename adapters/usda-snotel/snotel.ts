// Adapter: SNOTEL, the US Department of Agriculture's mountain snow stations
// (919 active on Dec 21, 2026, in 13 western states).
//
// Checked Dec 21, 2026 (AWDB REST API, no key):
// - Answers any page (Access-Control-Allow-Origin: *).
// - GET /data?stationTriplets=<a>,<b>&elements=TOBS,SNWD,WSPDV,WSPDX,WDIRV,
//   RHUM,RHUMV&
//   duration=HOURLY&beginDate=<day>&endDate=<day>: several stations in one
//   answer. Values come in inches, °F and mph (`storedUnitCode`), converted here.
// - Times are the station's own clock, a fixed number of hours from UTC
//   (`dataTimeZone`, −8 for most), without daylight saving. The list, with
//   that offset, comes from the station helper (adapters/station-relay).
// - Precipitation is a running total for the season that jitters from hour to
//   hour, so no hourly amount is shown.
// - About 100 stations measure humidity (Dec 22, 2026): the hour's average
//   (RHUMV) or the reading on the hour (RHUM).
// - Public domain (US government work); some values are provisional.

import type { Station, StationObservation } from '../../core/stations/stations';
import { NOT_AT_SEA, timeline } from '../../core/stations/stations';
import { US } from '../../core/sources/areas';
import type { UsRow } from '../station-relay/relay';

export const source = {
  id: 'usda-snotel',
  name: 'SNOTEL mountain snow stations',
  publisher: 'the USDA snow survey',
  provides: 'Measured temperature and snow depth at mountain snow stations in the western US',
  baseUrl: 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1',
  licence: 'US government work, public domain',
  attribution: 'SNOTEL data from the USDA Natural Resources Conservation Service',
  link: 'https://www.nrcs.usda.gov/resources/data-and-reports/snow-and-water-interactive-map',
  kind: 'stations',
  variables: ['air temperature', 'wind', 'gusts', 'snow depth', 'humidity'],
  area: US,
  time: { kind: 'observed', stepMinutes: 60 },
  gridKm: null,
  offline: false,
} as const;

export interface SnotelStation { station: Station; utcOffsetHours: number }

export function station([id, name, lat, lon, elevation, offset]: UsRow): SnotelStation {
  return {
    station: {
      id: `${source.id}:${id}`, name, provider: 'SNOTEL', sourceId: source.id, lat, lon, elevation,
      attribution: source.attribution, link: `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${encodeURIComponent(id.split(':')[0]!)}`,
    },
    utcOffsetHours: typeof offset === 'number' ? offset : -8,
  };
}

export const networkId = (stationId: string) => stationId.slice(source.id.length + 1);

/** Whole days either side, so every station's own clock is covered. */
export function dataUrl(stationIds: readonly string[], from: Date, now: Date): string {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const p = new URLSearchParams({
    stationTriplets: stationIds.map(networkId).join(','), elements: 'TOBS,SNWD,WSPDV,WSPDX,WDIRV,RHUM,RHUMV', duration: 'HOURLY',
    beginDate: day(from.getTime() - 86_400_000), endDate: day(now.getTime() + 86_400_000),
  });
  return `${source.baseUrl}/data?${p}`;
}

type Field = 'airTemp' | 'snowDepth' | 'windSpeed' | 'gust' | 'windDir' | 'humidity';
const FIELDS: Record<string, Field> = { TOBS: 'airTemp', SNWD: 'snowDepth', WSPDV: 'windSpeed', WSPDX: 'gust', WDIRV: 'windDir', RHUM: 'humidity', RHUMV: 'humidity' };
const CONVERT: Record<string, (v: number) => number> = { degF: (v) => ((v - 32) * 5) / 9, in: (v) => v * 2.54, mph: (v) => v * 1.609344, degree: (v) => v, pct: (v) => v };

/** Every station's readings by station id, oldest first. */
export function parseData(json: unknown, offsets: ReadonlyMap<string, number>): Map<string, StationObservation[]> {
  const out = new Map<string, StationObservation[]>();
  for (const s of (Array.isArray(json) ? json : []) as { stationTriplet?: unknown; data?: unknown }[]) {
    const id = `${source.id}:${String(s.stationTriplet)}`;
    const offset = offsets.get(id) ?? -8;
    const byTime = new Map<number, StationObservation>();
    for (const d of (Array.isArray(s.data) ? s.data : []) as { stationElement?: { elementCode?: string; ordinal?: number; storedUnitCode?: string }; values?: { date?: string; value?: unknown }[] }[]) {
      const e = d.stationElement;
      const field = FIELDS[e?.elementCode ?? ''];
      const convert = CONVERT[e?.storedUnitCode ?? ''];
      // A second sensor of the same kind (ordinal 2) is not the station's main one.
      if (!field || !convert || (e?.ordinal ?? 1) !== 1) continue;
      for (const v of d.values ?? []) {
        const t = Date.parse(`${String(v.date).replace(' ', 'T')}:00Z`) - offset * 3_600_000;
        if (Number.isNaN(t) || typeof v.value !== 'number') continue;
        const o = byTime.get(t) ?? { time: new Date(t), airTemp: null, windSpeed: null, windDir: null, gust: null, precip1h: null, snowDepth: null, humidity: null, visibility: null, ...NOT_AT_SEA };
        o[field] = convert(v.value);
        byTime.set(t, o);
      }
    }
    out.set(id, timeline([...byTime.values()]));
  }
  return out;
}

export async function fetchData(stations: readonly SnotelStation[], from: Date, now: Date, fetchFn: typeof fetch = fetch): Promise<Map<string, StationObservation[]>> {
  const res = await fetchFn(dataUrl(stations.map((s) => s.station.id), from, now));
  if (!res.ok) throw new Error(`SNOTEL: HTTP ${res.status}`);
  return parseData(await res.json(), new Map(stations.map((s) => [s.station.id, s.utcOffsetHours])));
}
