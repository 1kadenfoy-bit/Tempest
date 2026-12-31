// Adapter: wildfires in the United States, from the national interagency list
// that federal, state and tribal agencies keep (WFIGS, published by the
// National Interagency Fire Center). Safety information: shown as issued, with
// its source, time and link.
//
// Checked Dec 31, 2026:
// - Two open ArcGIS services, no key, open to web pages, held 5 minutes by the
//   server: current incidents (469: 250 wildfires "WF", the rest prescribed
//   burns "RX", which are left out) and current perimeters (9).
// - A fire leaves the list when it is declared out, so there are no fires that
//   ended in the past days, and FireOutDateTime is always empty.
// - Small fires are seldom closed: 216 of the 250 were a tenth of an acre or
//   less, or of no size, many of them months old. Only fires of an acre or
//   more are asked for, and any found in the last week; the panel says so.
// - Sizes are in acres; times are milliseconds. PercentContained is often empty.
import { formatIsoDay } from '../../core/units/format';
import type { Fire, FirePerimeter } from '../../core/air/fires';
import { US } from '../../core/sources/areas';
import { arr, obj } from '../read-json';

export const source = {
  id: 'nifc-wildfire',
  name: 'US wildfires (National Interagency Fire Center)',
  provides: 'Wildfires in the US on the Air quality map: place, containment, size, cause and dates, as issued',
  baseUrl: 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services',
  licence: 'Public domain (US Government)',
  attribution: 'US wildfires: National Interagency Fire Center, WFIGS, from federal, state, tribal and local agencies',
  link: 'https://www.nifc.gov/fire-information/maps',
  terms: 'Fires under an acre are shown in their first week only. The list may not reflect the current fire situation.',
  kind: 'fires',
  variables: ['fire locations', 'fire perimeters'],
  area: US,
  time: { kind: 'live' },
  gridKm: null,
  offline: false,
} as const;

const HECTARES = 0.40468564, DAY = 86_400_000, NEW_DAYS = 7;
const FIELDS = ['UniqueFireIdentifier', 'IncidentName', 'IncidentShortDescription', 'POOCounty', 'POOState', 'IncidentSize', 'PercentContained', 'FireDiscoveryDateTime', 'FireOutDateTime', 'FireCause'];
const PERIMETER_FIELDS = ['attr_UniqueFireIdentifier', 'poly_GISAcres', 'poly_PolygonDateTime', 'poly_MapMethod'];
const query = (service: string, extra: Record<string, string>) => `${source.baseUrl}/${service}/FeatureServer/0/query?${new URLSearchParams({ ...extra, outSR: '4326', f: 'geojson' })}`;

export function pointsUrl(now: Date): string {
  const since = new Date(now.getTime() - NEW_DAYS * DAY).toISOString().slice(0, 10);
  return query('WFIGS_Incident_Locations_Current', { where: `IncidentTypeCategory='WF' AND (IncidentSize>=1 OR FireDiscoveryDateTime>=DATE '${since}')`, outFields: FIELDS.join(','), geometryPrecision: '5' });
}
/** The perimeters of these fires, to about 20 m. */
export function perimetersUrl(ids: string[]): string {
  const list = ids.map((n) => `'${n.replace(/[^A-Za-z0-9-]/g, '')}'`).join(',');
  return query('WFIGS_Interagency_Perimeters_Current', { where: `attr_UniqueFireIdentifier IN (${list})`, outFields: PERIMETER_FIELDS.join(','), geometryPrecision: '5', maxAllowableOffset: '0.0002' });
}

const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const day = (x: unknown) => { const t = num(x); return t === null ? null : formatIsoDay(new Date(t)); };
const hectares = (acres: unknown) => { const a = num(acres); return a === null ? null : a * HECTARES; };
/** Words the list made from empty fields ("null Miles null from null, ") say nothing. */
const said = (x: unknown) => { const t = str(x); return /\bnull\b/.test(t) ? '' : t; };
/** The service tells its troubles in an answer that looks well. */
function features(json: unknown): Record<string, unknown>[] {
  if (!Array.isArray(obj(json).features)) throw new Error('unexpected US wildfire answer');
  return arr(obj(json).features).map(obj);
}

export function parsePoints(json: unknown): Fire[] {
  return features(json).flatMap((f) => {
    const p = obj(f.properties), [lon, lat] = arr(obj(f.geometry).coordinates).map(num), id = str(p.UniqueFireIdentifier);
    if (lat === null || lat === undefined || lon === null || lon === undefined || !id) return [];
    const contained = num(p.PercentContained), county = str(p.POOCounty), state = str(p.POOState).replace('US-', '');
    return [{
      id, year: Number(id.slice(0, 4)) || null, name: str(p.IncidentName), place: said(p.IncidentShortDescription) || [county && `${county} County`, state].filter(Boolean).join(', '),
      ignition: day(p.FireDiscoveryDateTime), out: day(p.FireOutDateTime), status: contained === null ? 'Containment not given' : `${contained}% contained`,
      sizeHa: hectares(p.IncidentSize), cause: str(p.FireCause), centre: null, response: '', ofNote: false, type: 'Fire', url: '', lat, lon,
    }];
  });
}

export function parsePerimeters(json: unknown): FirePerimeter[] {
  return features(json).flatMap((f) => {
    const g = obj(f.geometry), p = obj(f.properties);
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return [];
    return [{ type: 'Feature' as const, properties: { fire: str(p.attr_UniqueFireIdentifier), ha: hectares(p.poly_GISAcres), mapped: day(p.poly_PolygonDateTime), status: '', how: str(p.poly_MapMethod) }, geometry: { type: g.type, coordinates: g.coordinates } }];
  });
}
