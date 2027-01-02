// Adapter: Special Public Avalanche Warnings (SPAW), issued by Avalanche
// Canada when conditions are unusually dangerous for recreationists.
//
// Checked Dec 18, 2026:
// - GET https://api.avalanche.ca/spaw/en/areas answers a GeoJSON
//   FeatureCollection of the warned areas (empty while no warning is in
//   effect, as on Dec 18), no key, Access-Control-Allow-Origin: *. Avalanche
//   Canada's map draws these areas with a red outline. The app's own outline
//   is neutral and labelled: its regions are already outlined in their danger
//   colours, where red means High (Kaden, Jan 1 2027).
// - GET https://api.avalanche.ca/spaw/en/products answers null while no
//   warning is in effect, else one product (read Jan 2, 2027, with a warning
//   on): issueDateTime, expiryDateTime, specialProductType and the message. The
//   app shows only the areas, whether one holds the pin, and the warning's own
//   page (https://avalanche.ca/spaw); it never words the warning itself.
import { arr, obj, str } from '../read-json';
import { CANADA } from '../../core/sources/areas';

export const source = {
  id: 'avalanche-canada-spaw',
  name: 'Special Public Avalanche Warnings',
  publisher: 'Avalanche Canada',
  provides: 'The areas under a Special Public Avalanche Warning, as issued, with a link to the warning',
  baseUrl: 'https://api.avalanche.ca/spaw/en',
  licence: 'Public API (no licence stated)',
  terms: 'An undocumented endpoint, subject to change without notice. Shown as issued, online only.',
  attribution: 'Special Public Avalanche Warnings by Avalanche Canada',
  link: 'https://avalanche.ca/spaw',
  kind: 'avalanche-warnings',
  variables: ['avalanche warnings'],
  area: CANADA,
  time: { kind: 'issued', perDay: 1 },
  gridKm: null,
  offline: false,
} as const;

export const spawAreasUrl = () => `${source.baseUrl}/areas`;
export const spawProductsUrl = () => `${source.baseUrl}/products`;
export const SPAW_PAGE = 'https://avalanche.ca/spaw';

export interface SpawArea {
  id: string;
  geometry: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

/** The warned areas; features without a polygon are skipped. */
export function parseSpawAreas(json: unknown): SpawArea[] {
  return arr(obj(json).features).flatMap((f, k) => {
    const g = obj(obj(f).geometry);
    if ((g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) return [];
    const id = str(obj(f).id) || str(obj(obj(f).properties).id) || `spaw-${k}`;
    return [{ id, geometry: g as unknown as SpawArea['geometry'] }];
  });
}

/**
 * When the warning was issued and when it expires, where the product says (the
 * earliest and the latest, if there are several); null when none is in effect
 * or it does not say.
 */
export function spawTimes(json: unknown): { issued: Date | null; expiry: Date | null } {
  const list = Array.isArray(json) ? json : json ? [json] : [];
  const times = (key: string) => list.map((p) => obj(p)[key]).map((v) => new Date(typeof v === 'number' ? v : str(v) || NaN).getTime()).filter((t) => !Number.isNaN(t));
  const issued = times('issueDateTime'), expiry = times('expiryDateTime');
  return { issued: issued.length ? new Date(Math.min(...issued)) : null, expiry: expiry.length ? new Date(Math.max(...expiry)) : null };
}
