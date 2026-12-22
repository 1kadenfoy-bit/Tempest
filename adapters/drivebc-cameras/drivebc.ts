// Adapter: BC's highway cameras (DriveBC HighwayCams), the province's own list.
//
// webcams.csv, one row per view: id, cam_group (the views at one place share
// it), camName, links_camDetailsPage, links_imageURL, highway_number, caption,
// credit, region_name, orientation, latitude, longitude, elevation.
//
// Checked Dec 22, 2026: 1,045 views at 487 places, 257 KB, renewed about once
// a month. Any page may read it (Access-Control-Allow-Origin: *), 1,000
// requests a minute. Every picture is https://www.drivebc.ca/images/<id>.jpg.
// Every row has a place and a height (1 to 1,781 m); the views of one place share both.
// The pictures (40 to 80 KB) answer any page too, and carry their own time
// printed along the bottom. A camera out of service gives a black picture with
// a red bar. DriveBC's website also has each picture's time as data
// (www.drivebc.ca/api/webcams/), but no other page may read it (no CORS header).
// `credit` holds thanks or a note about the camera, some with HTML links.
import type { CameraSite } from '../../core/cameras/cameras';
import { BC } from '../../core/sources/areas';

export const source = {
  id: 'drivebc-cameras',
  name: 'BC highway cameras (DriveBC HighwayCams)',
  publisher: 'DriveBC',
  provides: 'Live pictures from the cameras beside BC’s highways and passes',
  listUrl: 'https://catalogue.data.gov.bc.ca/dataset/6b39a910-6c77-476f-ac96-7b4f18849b1c/resource/a9d52d85-8402-4ce7-b2ac-a2779837c48a/download/webcams.csv',
  licence: 'Open Government Licence – British Columbia',
  attribution: 'Contains information licensed under the Open Government Licence – British Columbia (DriveBC HighwayCams)',
  link: 'https://catalogue.data.gov.bc.ca/dataset/bc-highway-cams',
  kind: 'cameras',
  variables: ['camera pictures'],
  area: BC,
  time: { kind: 'live' },
  gridKm: null,
  offline: false,
} as const;

/** Rows of a CSV file; quoted fields may hold commas, line breaks and doubled quotes. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** A number, or null for an empty or odd field (an empty one must not become 0). */
const num = (s: string): number | null => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null);
/** A note as plain text: some hold HTML links. */
const plain = (s: string): string => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
/** A place's name without the way one of its cameras looks ("Duncan - N", "Golden eastbound"). */
const placeName = (s: string): string => s.replace(/(\s+-)?\s+([NS]?[EW]|[NS]|(north|south|east|west)bound)$/i, '');
const https = (s: string): string => (/^https?:\/\//.test(s) ? s.replace(/^http:/, 'https:') : '');

const NOTE = 'Newest pictures, each stamped with when it was taken. A black one with a red bar has no current picture';

/** The camera sites in the list, each with its views in the list's order. Rows without a place or a picture are left out. */
export function parseCameras(csv: string): CameraSite[] {
  const [head, ...rows] = csvRows(csv);
  if (!head) return [];
  const col = new Map(head.map((name, i) => [name.trim(), i]));
  const sites = new Map<string, CameraSite>();
  for (const r of rows) {
    const get = (name: string) => r[col.get(name) ?? -1]?.trim() ?? '';
    const id = get('id'), lat = num(get('latitude')), lon = num(get('longitude')), imageUrl = https(get('links_imageURL'));
    if (!id || lat === null || lon === null || !imageUrl) continue;
    const key = `${source.id}:${get('cam_group') || id}`;
    let site = sites.get(key);
    if (!site) {
      site = { id: key, name: placeName(get('camName')) || `Camera ${id}`, sourceId: source.id, lat, lon, elevation: num(get('elevation')), owner: source.publisher, note: NOTE, attribution: source.attribution, views: [] };
      sites.set(key, site);
    }
    site.views.push({
      id, caption: get('caption'), orientation: get('orientation'), imageUrl,
      link: https(get('links_camDetailsPage')) || source.link, credit: plain(get('credit')),
    });
  }
  return [...sites.values()];
}

/** Every camera. Throws when the list cannot be reached. */
export async function fetchCameras(fetchFn: typeof fetch = fetch): Promise<CameraSite[]> {
  const res = await fetchFn(source.listUrl);
  if (!res.ok) throw new Error(`DriveBC cameras: HTTP ${res.status}`);
  return parseCameras(await res.text());
}
