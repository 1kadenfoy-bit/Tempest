// Adapter: US weather stations from the National Weather Service's API:
// airports, fire weather stations (RAWS), ski areas, passes and avalanche
// centres' stations, and road and utility networks.
//
// Checked Dec 21, 2026 (https://api.weather.gov, no key):
// - Answers any page (Access-Control-Allow-Origin: *).
// - The station list has no box filter (id and state only) and runs to tens
//   of thousands, so the station helper files it by place once a week
//   (adapters/station-relay/relay.ts, `us/`).
// - GET /stations/{id}/observations/latest: one station's newest reading, kept
//   5 minutes. Some listed stations answer 404 or days-old readings.
// - GET /stations/{id}/observations?start=<ISO>&limit=500: newest first, every
//   5 to 60 minutes depending on the station.
// - Values carry their unit (wmoUnit:degC, km_h-1, degree_(angle), mm); null
//   when not measured. No snow depth.
// - Each value carries a quality letter (`qualityControl`): X and B failed the
//   checks and are left out; Q was questioned, and is left out for home
//   stations (`strict`), which this service carries too (Dec 22, 2026).
// - US airports' newest readings come with the station helper's files.
// - Public domain (US government work).

import type { Station, StationObservation } from '../../core/stations/stations';
import { hourly, NOT_AT_SEA } from '../../core/stations/stations';
import { US } from '../../core/sources/areas';
import type { UsRow } from '../station-relay/relay';

export const source = {
  id: 'nws-stations',
  name: 'US weather stations (National Weather Service)',
  publisher: 'the National Weather Service',
  provides: 'Measured temperature, wind and precipitation at weather stations across the US',
  baseUrl: 'https://api.weather.gov',
  licence: 'US government work, public domain',
  attribution: 'Weather station data from NOAA / National Weather Service',
  link: 'https://www.weather.gov/documentation/services-web-api',
  kind: 'stations',
  variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity', 'visibility'],
  area: US,
  time: { kind: 'observed', stepMinutes: 60 },
  gridKm: null,
  offline: false,
} as const;

export function station([id, name, lat, lon, elevation, network]: UsRow): Station {
  return {
    id: `${source.id}:${id}`, name, provider: String(network) || 'NWS', sourceId: source.id, lat, lon, elevation,
    attribution: source.attribution, link: `https://www.weather.gov/wrh/timeseries?site=${encodeURIComponent(id)}`,
  };
}

export const networkId = (stationId: string) => stationId.slice(stationId.indexOf(':') + 1);
export const latestUrl = (stationId: string) => `${source.baseUrl}/stations/${encodeURIComponent(networkId(stationId))}/observations/latest`;
export const seriesUrl = (stationId: string, from: Date) =>
  `${source.baseUrl}/stations/${encodeURIComponent(networkId(stationId))}/observations?${new URLSearchParams({ start: `${from.toISOString().slice(0, 19)}Z`, limit: '500' })}`;

type Obj = Record<string, unknown>;

/** A value in the unit the app keeps; null when missing or in a unit not seen before. */
function value(v: unknown, unit: string, bad: RegExp): number | null {
  const q = v as { value?: unknown; unitCode?: unknown; qualityControl?: unknown } | null | undefined;
  if (typeof q?.qualityControl === 'string' && bad.test(q.qualityControl)) return null;
  return typeof q?.value === 'number' && Number.isFinite(q.value) && q.unitCode === `wmoUnit:${unit}` ? q.value : null;
}

const km = (m: number | null): number | null => (m === null ? null : m / 1000);

export function parseObservation(feature: unknown, strict = false): StationObservation | null {
  const p = ((feature as { properties?: unknown } | null)?.properties ?? {}) as Obj;
  const time = new Date(String(p.timestamp ?? ''));
  if (Number.isNaN(time.getTime())) return null;
  const bad = strict ? /[XBQ]/ : /[XB]/;
  return {
    time,
    airTemp: value(p.temperature, 'degC', bad),
    windSpeed: value(p.windSpeed, 'km_h-1', bad),
    windDir: value(p.windDirection, 'degree_(angle)', bad),
    gust: value(p.windGust, 'km_h-1', bad),
    precip1h: value(p.precipitationLastHour, 'mm', bad),
    snowDepth: null,
    humidity: value(p.relativeHumidity, 'percent', bad),
    visibility: km(value(p.visibility, 'm', bad)), ...NOT_AT_SEA,
  };
}

/** One reading per hour, oldest first. */
export function parseSeries(json: unknown, strict = false): StationObservation[] {
  const f = (json as { features?: unknown } | null)?.features;
  return hourly((Array.isArray(f) ? f : []).flatMap((x) => parseObservation(x, strict) ?? []));
}

/** A station's newest reading; null when it has none (404). */
export async function fetchLatest(stationId: string, fetchFn: typeof fetch = fetch): Promise<StationObservation | null> {
  const res = await fetchFn(latestUrl(stationId));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`National Weather Service: HTTP ${res.status}`);
  return parseObservation(await res.json());
}

export async function fetchSeries(stationId: string, from: Date, fetchFn: typeof fetch = fetch, strict = false): Promise<StationObservation[]> {
  const res = await fetchFn(seriesUrl(stationId, from));
  if (!res.ok) throw new Error(`National Weather Service: HTTP ${res.status}`);
  return parseSeries(await res.json(), strict);
}
