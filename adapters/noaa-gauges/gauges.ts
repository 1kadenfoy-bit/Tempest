// Adapter: the US tide gauges (NOAA CO-OPS), the water's height as measured.
//
// Checked Dec 26, 2026 (api.tidesandcurrents.noaa.gov, no key, answers any
// page: Access-Control-Allow-Origin *):
// - GET /mdapi/prod/webapi/stations.json?type=waterlevels: 302 gauges, 239 of
//   them tidal (the others stand on the Great Lakes).
// - GET /api/prod/datagetter?product=water_level&date=latest: one gauge's
//   newest reading, every 6 minutes; &begin_date=&end_date= its past. `datum`
//   MLLW is the US chart's zero, metres, UTC. An error answers with status 200
//   (or 400) and an "error" member.
// - US government work, public domain. "q": "p" is preliminary.
import type { Station, StationObservation } from '../../core/stations/stations';
import { NOTHING_MEASURED } from '../../core/stations/stations';
import { US } from '../../core/sources/areas';

export const source = {
  id: 'noaa-gauges',
  name: 'US tide gauges (NOAA)',
  publisher: 'NOAA’s tide gauges',
  provides: 'The measured height of the sea at the US tide gauges',
  baseUrl: 'https://api.tidesandcurrents.noaa.gov',
  licence: 'US government work, public domain',
  attribution: 'NOAA Center for Operational Oceanographic Products and Services, preliminary readings',
  link: 'https://tidesandcurrents.noaa.gov',
  kind: 'tide-gauges',
  variables: ['water level'],
  area: US,
  time: { kind: 'observed', stepMinutes: 6 },
  gridKm: null,
  offline: false,
} as const;

type Obj = Record<string, unknown>;
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => typeof x === 'object' && x !== null) : []);

export function parseStations(json: unknown): Station[] {
  const list = (json as { stations?: unknown } | null)?.stations;
  if (!Array.isArray(list)) throw new Error('unexpected US tide gauge list');
  return objects(list).flatMap((s): Station[] => {
    if (s.tidal !== true || typeof s.id !== 'string' || typeof s.lat !== 'number' || typeof s.lng !== 'number') return [];
    return [{
      id: `${source.id}:${s.id}`, name: `${String(s.name)} tide gauge`, provider: 'NOAA', sourceId: source.id, lat: s.lat, lon: s.lng, elevation: null,
      attribution: source.attribution, link: `${source.link}/stationhome.html?id=${encodeURIComponent(s.id)}`,
    }];
  });
}

export function parseLevels(json: unknown): StationObservation[] {
  const answer = json as { data?: unknown; error?: { message?: unknown } } | null;
  if (!Array.isArray(answer?.data)) throw new Error(`US tide gauges: ${String(answer?.error?.message ?? 'unexpected answer')}`);
  return objects(answer.data).flatMap((r): StationObservation[] => {
    const t = Date.parse(`${String(r.t).replace(' ', 'T')}Z`), v = r.v === '' ? NaN : Number(r.v);
    return Number.isFinite(t) && Number.isFinite(v) ? [{ ...NOTHING_MEASURED, time: new Date(t), waterLevel: v }] : [];
  });
}

async function ask(path: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${source.baseUrl}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`US tide gauges: HTTP ${res.status}`);
  return res.json();
}
const levels = (stationId: string, when: Record<string, string>) =>
  `/api/prod/datagetter?${new URLSearchParams({ station: stationId.slice(source.id.length + 1), product: 'water_level', ...when, datum: 'MLLW', units: 'metric', time_zone: 'gmt', format: 'json' })}`;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replaceAll('-', '').replace('T', ' ');

export const fetchStations = async (fetchFn: typeof fetch = fetch) => parseStations(await ask('/mdapi/prod/webapi/stations.json?type=waterlevels', fetchFn));
export const fetchLatest = async (stationId: string, fetchFn: typeof fetch = fetch) => parseLevels(await ask(levels(stationId, { date: 'latest' }), fetchFn)).at(-1) ?? null;
export const fetchSeries = async (stationId: string, from: Date, to: Date, fetchFn: typeof fetch = fetch) =>
  parseLevels(await ask(levels(stationId, { begin_date: stamp(from), end_date: stamp(to) }), fetchFn));
