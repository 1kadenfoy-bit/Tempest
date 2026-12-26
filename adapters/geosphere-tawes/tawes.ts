// Adapter: Austria's weather stations (GeoSphere Austria, TAWES network), 288
// stations, 27 of them above 1,500 m on Dec 21, 2026.
//
// Checked Dec 21, 2026 (dataset.api.hub.geosphere.at, no key):
// - Answers any page (Access-Control-Allow-Origin: *). 5 requests a second and
//   240 an hour per address.
// - GET …/station/current/tawes-v1-10min/metadata: the station list (id, name
//   in capitals, state, lat, lon, altitude, is_active).
// - GET …/station/current/tawes-v1-10min?parameters=…&station_ids=a,b: the
//   newest 10 minutes, all stations in one answer; the features carry
//   coordinates and `station`.
// - GET …/station/historical/tawes-v1-10min?…&start=&end=: the same over time.
// - TL air °C, FF wind m/s, DD from °, FFX gust m/s, SCHNEE snow depth cm, RF humidity %, RR
//   precipitation of the past 10 minutes mm: an hour's amount is the sum of
//   its six, given only when all six came.
// - CC BY 4.0, credit "GeoSphere Austria".

import type { Station, StationObservation } from '../../core/stations/stations';
import { hourly, NOT_AT_SEA } from '../../core/stations/stations';
import { AUSTRIA } from '../../core/sources/areas';

export const source = {
  id: 'geosphere-tawes',
  name: 'Austrian weather stations (GeoSphere Austria)',
  publisher: 'GeoSphere Austria',
  provides: 'Measured temperature, wind, precipitation and snow depth at Austria’s weather stations',
  baseUrl: 'https://dataset.api.hub.geosphere.at/v1/station',
  licence: 'CC BY 4.0',
  attribution: 'Weather station data: GeoSphere Austria',
  link: 'https://data.hub.geosphere.at/dataset/tawes-v1-10min',
  kind: 'stations',
  variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'snow depth', 'humidity'],
  area: AUSTRIA,
  time: { kind: 'observed', stepMinutes: 10 },
  gridKm: null,
  offline: false,
} as const;

const PARAMETERS = 'TL,FF,DD,FFX,RR,SCHNEE,RF';
export const networkId = (stationId: string) => stationId.slice(source.id.length + 1);
export const listUrl = () => `${source.baseUrl}/current/tawes-v1-10min/metadata`;
export const latestUrl = (stationIds: readonly string[]) =>
  `${source.baseUrl}/current/tawes-v1-10min?${new URLSearchParams({ parameters: PARAMETERS, station_ids: stationIds.map(networkId).join(',') })}`;
export const seriesUrl = (stationId: string, from: Date, to: Date) =>
  `${source.baseUrl}/historical/tawes-v1-10min?${new URLSearchParams({
    parameters: PARAMETERS, start: from.toISOString().slice(0, 16), end: to.toISOString().slice(0, 16), station_ids: networkId(stationId),
  })}`;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const title = (s: string) => s.toLocaleLowerCase('de').replace(/(^|[\s\-/(.])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase('de'));

export function parseStations(json: unknown): Station[] {
  const list = (json as { stations?: unknown } | null)?.stations;
  return ((Array.isArray(list) ? list : []) as Record<string, unknown>[]).flatMap((s) => {
    const lat = num(s.lat), lon = num(s.lon);
    if (!s.id || lat === null || lon === null || s.is_active === false) return [];
    return [{
      id: `${source.id}:${String(s.id)}`, name: title(String(s.name ?? s.id)), provider: 'GeoSphere Austria', sourceId: source.id,
      lat, lon, elevation: num(s.altitude), attribution: source.attribution, link: source.link,
    }];
  });
}

/** Every station's readings by station id: 10-minute steps, precipitation left as the hour's sum where whole. */
export function parseReadings(json: unknown): Map<string, StationObservation[]> {
  const j = (json ?? {}) as { timestamps?: unknown; features?: unknown };
  const times = (Array.isArray(j.timestamps) ? j.timestamps : []).map((t) => new Date(String(t)));
  const out = new Map<string, StationObservation[]>();
  for (const f of (Array.isArray(j.features) ? j.features : []) as { properties?: { station?: unknown; parameters?: Record<string, { data?: unknown[] }> } }[]) {
    const p = f.properties?.parameters ?? {};
    const at = (key: string, i: number) => num(p[key]?.data?.[i]);
    const kmh = (v: number | null) => (v === null ? null : v * 3.6);
    out.set(`${source.id}:${String(f.properties?.station)}`, times.flatMap((time, i) => {
      if (Number.isNaN(time.getTime())) return [];
      const six = Array.from({ length: 6 }, (_, k) => (i >= k && time.getTime() - times[i - k]!.getTime() === k * 600_000 ? at('RR', i - k) : null));
      const whole = six.every((v): v is number => v !== null);
      return [{
        time, airTemp: at('TL', i), windSpeed: kmh(at('FF', i)), windDir: at('DD', i), gust: kmh(at('FFX', i)),
        precip1h: whole ? six.reduce((a, v) => a + v, 0) : null, snowDepth: at('SCHNEE', i),
        humidity: at('RF', i), visibility: null, ...NOT_AT_SEA,
      }];
    }));
  }
  return out;
}

async function getJson(url: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`GeoSphere Austria: HTTP ${res.status}`);
  return res.json();
}

export const fetchStations = async (fetchFn: typeof fetch = fetch) => parseStations(await getJson(listUrl(), fetchFn));
export const fetchLatest = async (stationIds: readonly string[], fetchFn: typeof fetch = fetch) => parseReadings(await getJson(latestUrl(stationIds), fetchFn));

/** One station's readings, one an hour (the reading on the hour, with the hour's precipitation). */
export async function fetchSeries(stationId: string, from: Date, to: Date, fetchFn: typeof fetch = fetch): Promise<StationObservation[]> {
  // An hour earlier, so the first hour's precipitation is whole.
  const all = parseReadings(await getJson(seriesUrl(stationId, new Date(from.getTime() - 3_600_000), to), fetchFn)).get(stationId) ?? [];
  return hourly(all);
}
