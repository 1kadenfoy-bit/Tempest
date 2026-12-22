// Adapter: stations copied for the app by the station helper
// (tools/stations/relay.mjs, .github/workflows/stations.yml). These networks'
// servers send no CORS header, so a web page may not read them; a scheduled
// GitHub job reads them twice an hour and puts the readings, as measured, into
// small files on the branch "station-data" (Kaden, Dec 21, 2026).
//
// Checked Dec 21, 2026:
// - https://raw.githubusercontent.com/<repo>/station-data/... answers any page
//   (Access-Control-Allow-Origin: *) and is kept five minutes on GitHub's side.
// - index.json: { made, cells[], us: { cells[] }, sources: { … } }.
// - cells/<west>_<south>.json (5° cells): { notices[], stations[] }, each
//   station { id, src, name, by, lat, lon, elev, n?, rows[] } with `n` its
//   notice, and each row [minutes since 1970, air °C, wind km/h, wind from °,
//   gust km/h, precipitation in the past hour mm, snow depth cm, relative
//   humidity %, visibility km], the past 50 h. The last two came on Dec 22:
//   older rows are shorter. Humidity is worked out from the dew point where a
//   report carries only that (airports).
// - latest/<west>_<south>.json: { stations[] }, each [id, name, lat, lon,
//   elevation m, network, ...row]: US airports ("Airport") and the stations of
//   NOAA's MADIS (adapters/noaa-madis), with their newest reading only.
// - us/<west>_<south>.json: the US station lists, for adapters/nws-stations and
//   adapters/usda-snotel, which ask for the readings themselves.
//
// Licences, read Dec 21, 2026:
// - BC snow stations: Open Government Licence – British Columbia (BC Data
//   Catalogue, "Current Season Automated Snow Weather Station Data").
// - SLF: CC BY 4.0, with a visible reference and a link to www.slf.ch. SLF asks
//   that its service not be read directly by many devices: the helper reads it
//   once for everyone.
// - Datamart partners: each report carries its provider's notice, shown word
//   for word with the station.
// - Quebec's climate stations: CC BY 4.0 (donneesquebec.ca, "RSCQ − Données
//   météorologiques horaires récentes", read Dec 22, 2026).
// - Airports: US government work (aviationweather.gov), public domain.

import type { Box, Station, StationLatest, StationObservation } from '../../core/stations/stations';
import { newest } from '../../core/stations/stations';
import type { SourceEntry } from '../../core/sources/catalogue';
import { source as airports } from './airports';
import { titleCase } from '../eccc-swob/swob';
import { ALBERTA, ATLANTIC, BC, MANITOBA, ONTARIO, QUEBEC, SWITZERLAND } from '../../core/sources/areas';

export const BASE = 'https://raw.githubusercontent.com/1kadenfoy-bit/Tempest/station-data';
const CELL_DEG = 5;

const DATAMART = 'https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_en';
const PARTNER_LICENCE = 'The provider’s own notice, shown with each station; distributed by Environment and Climate Change Canada';

type RelaySource = SourceEntry & { publisher: string; provides: string };
const shared = { kind: 'stations', time: { kind: 'observed', stepMinutes: 60 }, gridKm: null, offline: false } as const;

/** Every network the helper copies, by the `src` its stations carry. */
export const sources: readonly RelaySource[] = [
  {
    ...shared, id: 'bc-snow', name: 'BC automated snow weather stations', publisher: 'the station helper', area: BC,
    provides: 'Measured temperature, precipitation and snow depth at high, remote sites in BC',
    variables: ['air temperature', 'precipitation', 'snow depth'],
    licence: 'Open Government Licence – British Columbia',
    attribution: 'Contains information licensed under the Open Government Licence – British Columbia (automated snow weather stations)',
    link: 'https://catalogue.data.gov.bc.ca/dataset/current-season-automated-snow-weather-station-data',
  },
  {
    ...shared, id: 'bc-hydro', name: 'BC Hydro stations', publisher: 'the station helper', area: BC,
    provides: 'Measured temperature, precipitation and snow depth near BC Hydro’s reservoirs and rivers',
    variables: ['air temperature', 'wind', 'precipitation', 'snow depth'],
    licence: PARTNER_LICENCE, attribution: 'Observational data provided by BC Hydro (BCHydro)', link: DATAMART,
  },
  {
    ...shared, id: 'bc-highways', name: 'BC highway weather stations', publisher: 'the station helper', area: BC,
    provides: 'Measured temperature, wind, precipitation and snow depth beside BC’s highways and avalanche paths',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'snow depth', 'humidity'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Government of British Columbia: Ministry of Transportation and Infrastructure (BC-TRAN)', link: DATAMART,
  },
  {
    ...shared, id: 'bc-other', name: 'Rio Tinto, Capital Regional District, Metro Vancouver and BC air quality stations', publisher: 'the station helper', area: BC,
    provides: 'Measured weather around the Nechako reservoir, Greater Victoria and Metro Vancouver, and at BC’s air quality stations',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'snow depth', 'humidity'],
    licence: PARTNER_LICENCE, attribution: 'Observational data provided by Rio Tinto Inc., the Capital Regional District (CRD), Metro Vancouver Regional District (BC-MVRD) and the Government of British Columbia: Ministry of Environment (BC-ENV)', link: DATAMART,
  },
  {
    ...shared, id: 'alberta', name: 'Alberta wildfire and agriculture stations', publisher: 'the station helper', area: ALBERTA,
    provides: 'Measured temperature, wind and precipitation at Alberta’s fire lookouts and farm stations',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Government of Alberta: Forestry and Parks (AB-MFP), Agriculture and Irrigation (AB-MAI)', link: DATAMART,
  },
  {
    ...shared, id: 'bc-fire', name: 'BC wildfire weather stations', publisher: 'the station helper', area: BC,
    provides: 'Measured temperature, wind and precipitation at BC’s wildfire weather stations',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Government of British Columbia: Ministry of Forests (BC-FOR)', link: DATAMART,
  },
  {
    ...shared, id: 'on-highways', name: 'Ontario highway weather stations', publisher: 'the station helper', area: ONTARIO,
    provides: 'Measured temperature, wind and precipitation beside Ontario’s highways',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity', 'visibility'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Government of Ontario: Ministry of Transportation (ON-MTO)', link: DATAMART,
  },
  {
    ...shared, id: 'on-conservation', name: 'Ontario river and conservation stations', publisher: 'the station helper', area: ONTARIO,
    provides: 'Measured precipitation, and some temperatures, along Ontario’s rivers and around Toronto',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Toronto and Region Conservation Authority (TRCA) and the Government of Ontario: Ministry of Natural Resources and Forestry (ON-MNRF)', link: DATAMART,
  },
  {
    ...shared, id: 'manitoba', name: 'Manitoba agriculture and wildfire stations', publisher: 'the station helper', area: MANITOBA,
    provides: 'Measured temperature, wind and precipitation at Manitoba’s farm and wildfire stations',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the Government of Manitoba: Agriculture (MB-Ag), wildfire service (MB-NRIF)', link: DATAMART,
  },
  {
    ...shared, id: 'quebec', name: 'Quebec climate stations (RSCQ)', publisher: 'the station helper', area: QUEBEC,
    provides: 'Measured temperature, precipitation, snow depth and some wind across Quebec, in its parks and forests too',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'snow depth', 'humidity'],
    licence: 'CC BY 4.0', attribution: 'Réseau de surveillance du climat du Québec, ministère de l’Environnement (Gouvernement du Québec)',
    link: 'https://www.donneesquebec.ca/recherche/dataset/rscq-donnees-meteorologiques-horaires-recentes',
  },
  {
    ...shared, id: 'atlantic', name: 'Atlantic Canada road, wildfire and river stations', publisher: 'the station helper', area: ATLANTIC,
    provides: 'Measured weather beside highways in New Brunswick, Nova Scotia and PEI, at New Brunswick’s wildfire stations and on Newfoundland and Labrador’s rivers',
    variables: ['air temperature', 'wind', 'gusts', 'precipitation', 'humidity', 'snow depth'],
    licence: PARTNER_LICENCE,
    attribution: 'Observational data provided by the governments of New Brunswick, Nova Scotia, Prince Edward Island, and Newfoundland and Labrador', link: DATAMART,
  },
  {
    ...shared, id: 'slf', name: 'SLF avalanche stations (IMIS)', publisher: 'the station helper', area: SWITZERLAND,
    provides: 'Measured temperature, wind and snow depth high in the Swiss Alps',
    variables: ['air temperature', 'wind', 'gusts', 'snow depth', 'humidity'],
    licence: 'CC BY 4.0', attribution: 'WSL Institute for Snow and Avalanche Research SLF', link: 'https://www.slf.ch',
  },
  airports,
];

const bySrc = new Map(sources.map((s) => [s.id, s]));

export interface RelayIndex { cells: ReadonlySet<string>; latest: ReadonlySet<string>; us: ReadonlySet<string> }

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function parseIndex(json: unknown): RelayIndex {
  const j = (json ?? {}) as Obj;
  return { cells: strings(j.cells), latest: strings(j.latest), us: strings((j.us as Obj | null)?.cells) };
}

/** The names of the 5° cells a box touches. */
export function cellKeys(box: Box): string[] {
  const out: string[] = [];
  const floor = (v: number) => Math.floor(v / CELL_DEG) * CELL_DEG;
  for (let y = floor(box[1]); y < box[3]; y += CELL_DEG) {
    for (let x = floor(box[0]); x < box[2]; x += CELL_DEG) out.push(`${((x + 540) % 360) - 180}_${y}`);
  }
  return out;
}

function observation(r: unknown): StationObservation[] {
  if (!Array.isArray(r) || num(r[0]) === null) return [];
  return [{
    time: new Date(num(r[0])! * 60_000), airTemp: num(r[1]), windSpeed: num(r[2]), windDir: num(r[3]),
    gust: num(r[4]), precip1h: num(r[5]), snowDepth: num(r[6]), humidity: num(r[7]), visibility: num(r[8]),
  }];
}

export interface RelayStation extends StationLatest { observations: StationObservation[] }

/** A cell's stations with their past two days. Networks this app does not know are left out. */
export function parseCell(json: unknown): RelayStation[] {
  const j = (json ?? {}) as Obj;
  const notices = Array.isArray(j.notices) ? j.notices : [];
  return (Array.isArray(j.stations) ? (j.stations as Obj[]) : []).flatMap((s) => {
    const src = bySrc.get(str(s.src));
    const lat = num(s.lat), lon = num(s.lon);
    if (!src || lat === null || lon === null || !str(s.id)) return [];
    const observations = (Array.isArray(s.rows) ? s.rows : []).flatMap(observation);
    const notice = typeof s.n === 'number' ? str(notices[s.n]) : '';
    const station: Station = {
      id: `${src.id}:${str(s.id)}`, name: titleCase(str(s.name) || str(s.id)), provider: str(s.by) || src.name, sourceId: src.id,
      lat, lon, elevation: num(s.elev),
      attribution: (notice || src.attribution).replace(/\.$/, ''), link: src.link,
    };
    return [{ station, latest: newest(observations), observations }];
  });
}

/** One station of the `latest` files, with its newest reading. */
export interface LatestRow { id: string; name: string; lat: number; lon: number; elevation: number | null; network: string; reading: StationObservation | null }

export function parseLatest(json: unknown): LatestRow[] {
  const list = ((json ?? {}) as Obj).stations;
  return (Array.isArray(list) ? list : []).flatMap((r: unknown) => {
    if (!Array.isArray(r) || !str(r[0]) || num(r[2]) === null || num(r[3]) === null) return [];
    return [{ id: str(r[0]), name: titleCase(str(r[1]) || str(r[0])), lat: num(r[2])!, lon: num(r[3])!, elevation: num(r[4]), network: str(r[5]), reading: newest(observation(r.slice(6))) }];
  });
}

/** One US station as the lists give it: National Weather Service id or SNOTEL triplet, name, lat, lon, elevation, network or hours from UTC. */
export type UsRow = [id: string, name: string, lat: number, lon: number, elevation: number | null, extra: string | number];
export interface UsLists { nws: UsRow[]; snotel: UsRow[] }

export function parseUs(json: unknown): UsLists {
  const j = (json ?? {}) as Obj;
  const rows = (v: unknown) => (Array.isArray(v) ? v : []).filter((r): r is UsRow => Array.isArray(r) && typeof r[0] === 'string' && num(r[2]) !== null && num(r[3]) !== null);
  return { nws: rows(j.nws), snotel: rows(j.snotel) };
}

async function getJson(path: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${BASE}/${path}`);
  if (!res.ok) throw new Error(`Station helper: HTTP ${res.status}`);
  return res.json();
}

export const fetchIndex = async (fetchFn: typeof fetch = fetch) => parseIndex(await getJson('index.json', fetchFn));
export const fetchCell = async (key: string, fetchFn: typeof fetch = fetch) => parseCell(await getJson(`cells/${key}.json`, fetchFn));
export const fetchLatest = async (key: string, fetchFn: typeof fetch = fetch) => parseLatest(await getJson(`latest/${key}.json`, fetchFn));
export const fetchUs = async (key: string, fetchFn: typeof fetch = fetch) => parseUs(await getJson(`us/${key}.json`, fetchFn));
