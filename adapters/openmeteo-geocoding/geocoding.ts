// Adapter: Open-Meteo's place search, for names outside BC (and a second
// opinion inside it). Its places come from GeoNames.
//
// Checked Dec 4, 2026 with live answers from geocoding-api.open-meteo.com
// (open-meteo.com itself could not be opened from the build machine, so the
// licence and limits below are from the project's own notes, docs/05, and are
// unconfirmed against the page; check them there before a public release):
// - Search: GET https://geocoding-api.open-meteo.com/v1/search with name (2
//   letters or more; from 3 it matches the start of names, no wildcard
//   needed), count (1–100), language, format=json.
// - Answer: {results: [{id, name, latitude, longitude, elevation (m),
//   feature_code (GeoNames: PPL town, MT mountain, PRK park…), country,
//   admin1, admin2…}]}; no "results" key when nothing matches.
// - Browsers may call it: Access-Control-Allow-Origin: *.
// - Free for non-commercial use under the shared Open-Meteo limits (10,000
//   calls a day; this app asks once per search, ~300 ms after typing stops,
//   and keeps answers for the session). Place data: GeoNames, CC BY 4.0.

import { expandQuery, WORLD_ID_PREFIX, type Place, type PlaceKind } from '../../core/search/search';
import { WORLD } from '../../core/sources/area';

export const source = {
  id: 'openmeteo-geocoding',
  name: 'Open-Meteo place search',
  provides: 'Place search: names of towns, peaks, lakes and parks worldwide',
  baseUrl: 'https://geocoding-api.open-meteo.com/v1/search',
  licence: 'CC BY 4.0 (place data: GeoNames; Open-Meteo free tier, non-commercial use)',
  attribution: 'Place names from GeoNames via Open-Meteo.com (CC BY 4.0)',
  link: 'https://open-meteo.com/en/docs/geocoding-api',
  terms: 'Free for non-commercial use within Open-Meteo\'s shared limits; asked only while searching',
  kind: 'places',
  variables: ['place names'],
  area: WORLD,
  time: { kind: 'fixed' },
  gridKm: null,
  offline: false,
} as const;

/** Names asked for per search. */
export const PAGE_SIZE = 20;

export function searchUrl(query: string, count = PAGE_SIZE): string {
  const u = new URL(source.baseUrl);
  u.searchParams.set('name', expandQuery(query).replace(/\*$/, ''));
  u.searchParams.set('count', String(count));
  u.searchParams.set('language', 'en');
  u.searchParams.set('format', 'json');
  return u.toString();
}

/** GeoNames feature codes onto the app's kinds, with the label a row shows. */
const MOUNTAIN: Record<string, string> = {
  MT: 'Mountain', MTS: 'Mountains', PK: 'Peak', PKS: 'Peaks', HLL: 'Hill', HLLS: 'Hills', RDGE: 'Ridge', PASS: 'Pass',
  VAL: 'Valley', GLCR: 'Glacier', VLC: 'Volcano', CLF: 'Cliff', SPUR: 'Spur', MESA: 'Mesa',
};
const PARK: Record<string, string> = { PRK: 'Park', RES: 'Reserve', CNSV: 'Conservation area', PRKGT: 'Park gate', RESN: 'Reserve', RESV: 'Reservation', AREA: 'Area' };
const WATER: Record<string, string> = { LK: 'Lake', LKS: 'Lakes', STM: 'Stream', SEA: 'Sea', BAY: 'Bay', FJD: 'Fjord', RSV: 'Reservoir', GULF: 'Gulf', OCN: 'Ocean', INLT: 'Inlet', ISL: 'Island', ISLS: 'Islands' };
/** Whole countries and regions: the map goes there at a wide zoom, not a street zoom. */
const BIG: Record<string, [string, number]> = { PCLI: ['Country', 4], PCLD: ['Territory', 4], PCL: ['Country', 4], PCLIX: ['Country', 4], ADM1: ['Region', 6], ADM2: ['District', 8], TERR: ['Territory', 4] };

export function kindOf(code: string): { kind: PlaceKind; type: string; zoom?: number } {
  if (MOUNTAIN[code]) return { kind: 'mountain', type: MOUNTAIN[code]! };
  if (code.startsWith('PPL')) return { kind: 'locality', type: code === 'PPLC' ? 'Capital' : 'Town' };
  if (PARK[code]) return { kind: 'park', type: PARK[code]! };
  if (WATER[code]) return { kind: 'water', type: WATER[code]! };
  if (BIG[code]) return { kind: 'other', type: BIG[code]![0], zoom: BIG[code]![1] };
  return { kind: 'other', type: 'Place' };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Places from a search answer; anything malformed is left out. */
export function parsePlaces(json: unknown): Place[] {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const out: Place[] = [];
  for (const r of results as Record<string, unknown>[]) {
    const name = str(r?.name);
    const lat = r?.latitude;
    const lon = r?.longitude;
    if (!name || typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const k = kindOf(str(r.feature_code) ?? '');
    const id = String(r.id ?? `${name}@${lat},${lon}`);
    const area = [str(r.admin1), str(r.country)].filter((x, i, a) => x && a.indexOf(x) === i).join(', ') || null;
    out.push({
      id: `${WORLD_ID_PREFIX}${id}`,
      featureId: `${WORLD_ID_PREFIX}${id}`,
      name,
      kind: k.kind,
      type: k.type,
      area,
      lat,
      lon,
      elevation: typeof r.elevation === 'number' && Number.isFinite(r.elevation) ? r.elevation : null,
      official: true,
      rescinded: false,
      ...(k.zoom ? { zoom: k.zoom } : {}),
    });
  }
  return out;
}

/** Search the world's names. Throws on an error answer; abortable. */
export async function fetchPlaces(query: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<Place[]> {
  const res = await fetchImpl(searchUrl(query), { signal: signal ?? null });
  if (!res.ok) throw new Error(`Open-Meteo place search answered ${res.status}`);
  return parsePlaces(await res.json());
}
