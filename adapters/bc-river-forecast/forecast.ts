// Adapter: the BC River Forecast Centre's 10-day forecast of flow (its CLEVER
// model), and the past three days of every gauge in Canada, copied for the app by the
// station helper (tools/rivers/relay.mjs) into small files on the branch
// "station-data", as the Centre's server lets no web page read it.
//
// The helper also keeps each gauge's daily flow of the past year, one small file
// a gauge: Water Survey of Canada, Environment and Climate Change Canada.
//
// Checked Dec 26, 2026:
// - One CSV a gauge (bcrfc.env.gov.bc.ca/freshet/clever/<id>.CSV): hourly flow
//   with a lower and an upper bound, 325 gauges; the helper keeps every third
//   hour. New on working days, it seems: on Dec 26 the newest was Dec 24's.
// - Licence: Open Government Licence – British Columbia. The files say "users
//   of this data must accept all responsibility for the use and interpretation".
// - Over the three quiet days after that issue, set to meet each river's last
//   reading, its typical miss a day ahead was 6 to 7%, against 5% for the
//   river staying as it was; no storm has been checked yet.
import { BC } from '../../core/sources/areas';
import type { DailyFlow, FlowForecast, Readings } from '../../core/rivers/gauges';
import { arr, obj } from '../read-json';
import { BASE } from '../station-relay/relay';

export const source = {
  id: 'bc-river-forecast',
  name: 'BC River Forecast Centre (CLEVER)',
  provides: 'How the Rivers layer’s flows go on, 10 days ahead',
  baseUrl: BASE,
  licence: 'Open Government Licence – British Columbia',
  attribution: 'Contains information licensed under the Open Government Licence – British Columbia (BC River Forecast Centre, CLEVER model)',
  link: 'https://bcrfc.env.gov.bc.ca/freshet/map_clever.html',
  kind: 'river-forecast',
  variables: ['river flow'],
  area: BC,
  time: { kind: 'forecast', reachHours: 240, stepMinutes: 60, perDay: 1 },
  gridKm: null,
  offline: false,
  terms: 'Not a flood warning: those are on the Centre’s own page.',
} as const;

const list = (v: unknown): number[] => arr(v).map((x) => (typeof x === 'number' ? x : NaN));
const listOrNull = (v: unknown): (number | null)[] => arr(v).map((x) => (typeof x === 'number' ? x : null));

export function parseForecast(json: unknown): Map<string, FlowForecast> {
  const every = Number(obj(json).step), out = new Map<string, FlowForecast>();
  if (!(every > 0)) throw new Error('unexpected river forecast');
  for (const [id, v] of Object.entries(obj(obj(json).gauges))) {
    // A gauge can have its own step, and none has to have bounds.
    const f = obj(v), step = typeof f.step === 'number' ? f.step : every, q = list(f.q), lo = f.lo === undefined ? q : list(f.lo), hi = f.hi === undefined ? q : list(f.hi);
    if (q.length > 1 && lo.length === q.length && hi.length === q.length && Number.isFinite(f.from) && Number.isFinite(f.issued)) out.set(id, { issued: f.issued as number, from: f.from as number, step, q, lo, hi });
  }
  return out;
}
export function parsePast(json: unknown): Map<string, Readings> {
  const from = obj(json).from;
  if (typeof from !== 'number') throw new Error('unexpected river readings');
  return new Map(Object.entries(obj(obj(json).gauges)).map(([id, v]) => [id, { from, level: listOrNull(arr(v)[0]), flow: listOrNull(arr(v)[1]) }]));
}

async function read(file: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${BASE}/rivers/${file}.json`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
export function parseYear(json: unknown): DailyFlow {
  const { from, flow } = obj(json);
  if (typeof from !== 'number' || !Array.isArray(flow)) throw new Error('unexpected daily flows');
  return { from, flow: listOrNull(flow) };
}
/** One gauge's daily flow over the past year. */
export const fetchYear = async (id: string, fetchFn: typeof fetch = fetch) => parseYear(await read(`year/${id}`, fetchFn));
export const fetchForecast = async (fetchFn: typeof fetch = fetch, file = 'forecast') => parseForecast(await read(file, fetchFn));
/** The past three days of a province's or a state's gauges (its two letters). */
export const fetchPast = async (prov: string, fetchFn: typeof fetch = fetch) => parsePast(await read(prov === 'BC' ? 'past' : `past-${prov}`, fetchFn));
