// Adapter: the Canadian Hydrographic Service's tide gauges, the water's
// height as measured, from its Integrated Water Level System.
//
// Checked Dec 26, 2026 (api-iwls.dfo-mpo.gc.ca/api/v1, no key):
// - Answers any page (Access-Control-Allow-Origin: *).
// - GET /stations: all 1,577 places (918 kB), each with
//   the series it has. "wlo" is what is measured, "wlp-hilo" the tide tables'
//   highs and lows: a gauge without those stands on a lake or a river without
//   a tide (the Great Lakes, Montréal).
// - GET /stations/data/latest: the past 20 minutes of every working gauge in
//   one answer: 114 that day, 75 of them tidal.
// - GET /stations/<id>/data?time-series-code=wlo&from=&to=&resolution=: a
//   gauge's past.
// - Metres above the chart's zero, the same one the Tides layer counts from.
//   qcFlagCode 1 is good, 2 not judged, 3 doubtful: those are left out.
//
// Licence, read Dec 26, 2026 (www.tides.gc.ca/en/licence-agreement) and
// accepted by Kaden the same day: free use, never for sale or profit, not for
// navigation, with the notice below in a prominent place.
import type { Station, StationLatest, StationObservation } from '../../core/stations/stations';
import { newest, NOTHING_MEASURED } from '../../core/stations/stations';
import { CANADA } from '../../core/sources/areas';

/** The notice the licence asks for, word for word. */
export const NOTICE = 'This product is not to be used for navigation. This product was made by or for the User Tempest and contains intellectual property (Data) of the Canadian Hydrographic Service of the Department of Fisheries and Oceans. The copyrights in the Data are and remain the property of His Majesty the King in Right of Canada and shall not be sold, licensed, leased, assigned or given to a third party. The incorporation of the Data in this product does not constitute an endorsement or an approval of this product by the Canadian Hydrographic Service, the Department of Fisheries and Oceans or His Majesty the King in Right of Canada.';

export const source = {
  id: 'chs-gauges',
  name: 'Canadian tide gauges (CHS)',
  publisher: 'the Canadian Hydrographic Service',
  provides: 'The measured height of the sea at Canada’s tide gauges',
  baseUrl: 'https://api-iwls.dfo-mpo.gc.ca/api/v1',
  licence: 'CHS licence agreement: free, not for sale or profit, not for navigation',
  attribution: NOTICE,
  link: 'https://www.tides.gc.ca/en/licence-agreement',
  kind: 'tide-gauges',
  variables: ['water level'],
  area: CANADA,
  time: { kind: 'observed', stepMinutes: 15 },
  gridKm: null,
  offline: false,
} as const;

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => typeof x === 'object' && x !== null) : []);

/** The gauges that stand in tidal water and measure it. */
export function parseStations(json: unknown): Station[] {
  if (!Array.isArray(json)) throw new Error('unexpected tide gauge list');
  return objects(json).flatMap((s): Station[] => {
    const lat = num(s.latitude), lon = num(s.longitude), codes = new Set(objects(s.timeSeries).map((t) => t.code));
    if (typeof s.id !== 'string' || lat === null || lon === null || !codes.has('wlo') || !codes.has('wlp-hilo')) return [];
    return [{
      id: `${source.id}:${s.id}`, name: `${typeof s.officialName === 'string' ? s.officialName : 'Unnamed'} tide gauge`, provider: 'Canadian Hydrographic Service', sourceId: source.id,
      lat, lon, elevation: null, attribution: 'Canadian Hydrographic Service', link: typeof s.code === 'string' && /^\d+$/.test(s.code) ? `https://www.tides.gc.ca/en/stations/${s.code}` : source.link,
    }];
  });
}

const DOUBTFUL = '3';
export function parseLevels(json: unknown): StationObservation[] {
  if (!Array.isArray(json)) throw new Error('unexpected tide gauge answer');
  return objects(json).flatMap((r): StationObservation[] => {
    const t = Date.parse(String(r.eventDate)), waterLevel = num(r.value);
    return Number.isFinite(t) && waterLevel !== null && r.qcFlagCode !== DOUBTFUL ? [{ ...NOTHING_MEASURED, time: new Date(t), waterLevel }] : [];
  });
}

export function parseLatest(json: unknown): Map<string, StationObservation> {
  if (!Array.isArray(json)) throw new Error('unexpected tide gauge answer');
  return new Map(objects(json).flatMap((s): [string, StationObservation][] => {
    const last = newest(parseLevels(s.measurementDTOs ?? []));
    return last && typeof s.stationId === 'string' ? [[`${source.id}:${s.stationId}`, last]] : [];
  }));
}

async function ask(path: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${source.baseUrl}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Tide gauges: HTTP ${res.status}`);
  return res.json();
}

export const fetchStations = async (fetchFn: typeof fetch = fetch) => parseStations(await ask('/stations', fetchFn));
/** Every working gauge with its newest reading. */
export async function fetchLatest(stations: readonly Station[], fetchFn: typeof fetch = fetch): Promise<StationLatest[]> {
  const got = parseLatest(await ask('/stations/data/latest', fetchFn));
  return stations.flatMap((station) => { const latest = got.get(station.id); return latest ? [{ station, latest }] : []; });
}

const stamp = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;
export const seriesPath = (stationId: string, from: Date, to: Date) =>
  `/stations/${encodeURIComponent(stationId.slice(source.id.length + 1))}/data?${new URLSearchParams({ 'time-series-code': 'wlo', from: stamp(from), to: stamp(to), resolution: 'FIFTEEN_MINUTES' })}`;
export const fetchSeries = async (stationId: string, from: Date, to: Date, fetchFn: typeof fetch = fetch) => parseLevels(await ask(seriesPath(stationId, from, to), fetchFn));
