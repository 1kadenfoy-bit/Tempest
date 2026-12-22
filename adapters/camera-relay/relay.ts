// Adapter: the cameras outside BC, from the lists the camera helper copies
// once a day (tools/cameras/relay.mjs, .github/workflows/stations.yml) to the
// branch "station-data" (Kaden, Dec 22, 2026: cameras "should cover the same
// area as weather stations. Find all the cameras you can"). Only the lists are
// copied: each picture loads from its source's own address when it is opened.
//
// Checked Dec 22, 2026:
// - cameras/index.json: { made, cells[], sources: { … } }.
// - cameras/<west>_<south>.json (5° cells): { places[] }, each [id, source,
//   name, lat, lon, elevation m or null, whose camera, page, pictures[]], each
//   picture [address, caption, the way it looks]. About 14,400 places in 88
//   cells, the biggest 73 KB as it travels.
// - Every source gave a current picture without a key. What each says about
//   use is in docs/05-data-sources.md, "Cameras outside BC".
// - foto-webcam.eu's terms: ./foto-webcam.ts.
import type { CameraSetting, CameraSite } from '../../core/cameras/cameras';
import type { Area } from '../../core/sources/area';
import { ALBERTA, NORTH_AMERICA, ONTARIO, US } from '../../core/sources/areas';
import type { SourceEntry } from '../../core/sources/catalogue';
import { source as fotoWebcam } from './foto-webcam';

export const BASE = 'https://raw.githubusercontent.com/1kadenfoy-bit/Tempest/station-data/cameras';

export type CameraSource = SourceEntry & {
  publisher: string;
  provides: string;
  /** Whose cameras they are, for the panel's caption. */
  owner: string;
  setting: CameraSetting;
  pictureOpensSource?: boolean;
};

/** A state, a county or a city, as a box round it. */
const around = (name: string, w: number, s: number, e: number, n: number): Area => ({ name, rings: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const CALIFORNIA = around('California', -124.6, 32.4, -114.0, 42.1);
const WASHINGTON = around('Washington', -124.9, 45.5, -116.8, 49.1);

const shared = {
  kind: 'cameras', variables: ['road and weather pictures'], time: { kind: 'live' }, gridKm: null, offline: false,
  publisher: 'the camera helper',
} as const;
const road = { ...shared, setting: 'road' } as const;
const town = { ...shared, setting: 'town' } as const;
const mountain = { ...shared, setting: 'mountain' } as const;
const PUBLIC_DOMAIN = 'US government work, public domain';

export const sources: readonly CameraSource[] = [
  fotoWebcam,
  {
    ...mountain, id: 'alert-california', name: 'ALERTCalifornia', owner: 'ALERTCalifornia', area: CALIFORNIA,
    provides: 'Pictures from fire-watch cameras on California’s peaks and ridges',
    licence: 'For public use with credit', attribution: 'ALERTCalifornia | UC San Diego', link: 'https://cameras.alertcalifornia.org/',
  },
  {
    ...mountain, id: 'us-parks', name: 'US national park cameras', owner: 'National Park Service', area: US,
    provides: 'Pictures from the air quality cameras in US national parks',
    licence: PUBLIC_DOMAIN, attribution: 'Picture from the US National Park Service', link: 'https://www.nps.gov/subjects/air/webcams.htm',
  },
  {
    ...mountain, id: 'mexico', name: 'Webcams de México', owner: 'Webcams de México', area: around('Mexico', -118.5, 14.3, -86.5, 32.8),
    provides: 'Pictures of Popocatépetl, the Volcán de Colima and towns in Mexico',
    licence: '© Webcams de México: each picture is shown from its own address, never stored',
    attribution: 'Picture from Webcams de México', link: 'https://webcamsdemexico.com/',
  },
  {
    ...road, id: 'ca-highways', name: 'California highway cameras (Caltrans)', owner: 'Caltrans', area: CALIFORNIA,
    provides: 'Pictures of California’s highways and passes', licence: 'Free to use, no charge (Caltrans)',
    attribution: 'Picture from Caltrans', link: 'https://cwwp2.dot.ca.gov/vm/iframemap.htm',
  },
  {
    ...road, id: 'wa-highways', name: 'Washington highway cameras (WSDOT)', owner: 'WSDOT', area: WASHINGTON,
    provides: 'Pictures of Washington’s highways, passes and small airports', licence: 'Public map layer of WSDOT, for low-volume use',
    attribution: 'Picture from the Washington State Department of Transportation', link: 'https://wsdot.com/travel/real-time/map/',
  },
  {
    ...road, id: 'or-highways', name: 'Oregon highway cameras (TripCheck)', owner: 'ODOT TripCheck', area: around('Oregon', -124.7, 41.9, -116.4, 46.3),
    provides: 'Pictures of Oregon’s highways and passes', licence: '© Oregon Department of Transportation; public map layer of Oregon Emergency Management',
    attribution: 'Camera courtesy of ODOT', link: 'https://www.tripcheck.com/',
  },
  {
    ...road, id: 'ia-highways', name: 'Iowa highway cameras', owner: 'Iowa DOT', area: around('Iowa', -96.7, 40.3, -90.1, 43.6),
    provides: 'Pictures of Iowa’s highways', licence: 'CC BY 4.0', attribution: 'Picture from the Iowa Department of Transportation', link: 'https://511ia.org/',
  },
  {
    ...road, id: 'ky-highways', name: 'Kentucky highway cameras', owner: 'TRIMARC', area: around('Kentucky', -89.6, 36.4, -81.9, 39.2),
    provides: 'Pictures of highways around Louisville', licence: 'Public map layer of the Kentucky Transportation Cabinet',
    attribution: 'Picture from TRIMARC and the Kentucky Transportation Cabinet', link: 'https://www.trimarc.org/',
  },
  {
    ...road, id: 'la-highways', name: 'Louisiana highway cameras', owner: 'Louisiana DOTD', area: around('Louisiana', -94.1, 28.8, -88.7, 33.1),
    provides: 'Pictures of Louisiana’s highways', licence: 'Public map layer of the state’s emergency office (GOHSEP)',
    attribution: 'Picture from the Louisiana Department of Transportation and Development', link: 'https://511la.org/',
  },
  {
    ...road, id: 'fl-highways', name: 'Florida highway cameras', owner: 'FL511', area: around('Florida', -87.7, 24.3, -79.8, 31.1),
    provides: 'Pictures of Florida’s highways', licence: 'Public map layer of the Florida Division of Emergency Management',
    attribution: 'Picture from the Florida Department of Transportation (FL511)', link: 'https://fl511.com/',
  },
  {
    ...town, id: 'il-lake-county', name: 'Lake County cameras, Illinois', owner: 'Lake County PASSAGE', area: around('Lake County, Illinois', -88.3, 42.1, -87.7, 42.6),
    provides: 'Pictures of crossings north of Chicago', licence: 'CC BY-SA 2.0 (Illinois Department of Transportation’s layer)',
    attribution: 'Picture from Lake County PASSAGE', link: 'https://www.lakecountypassage.com/',
  },
  {
    ...town, id: 'king-county', name: 'King County cameras, Washington', owner: 'King County', area: around('King County, Washington', -122.6, 47.0, -121.0, 47.8),
    provides: 'Pictures of roads around Seattle', licence: 'Public map layer of King County',
    attribution: 'Picture from King County Roads', link: 'https://kingcounty.gov/en/dept/local-services/transit-transportation-roads/roads-and-bridges',
  },
  {
    ...town, id: 'austin', name: 'Austin cameras', owner: 'City of Austin', area: around('Austin, Texas', -98.1, 30.0, -97.4, 30.7),
    provides: 'Pictures of crossings in Austin, Texas', licence: 'City of Austin open data',
    attribution: 'Picture from the City of Austin', link: 'https://data.mobility.austin.gov/',
  },
  {
    ...town, id: 'toronto', name: 'Toronto cameras', owner: 'City of Toronto', area: ONTARIO,
    provides: 'Pictures of crossings and expressways in Toronto', licence: 'Open Government Licence – Toronto',
    attribution: 'Contains information licensed under the Open Government Licence – Toronto', link: 'https://open.toronto.ca/dataset/traffic-cameras/',
  },
  {
    ...town, id: 'calgary', name: 'Calgary cameras', owner: 'City of Calgary', area: ALBERTA,
    provides: 'Pictures of main roads in Calgary', licence: 'Open Government Licence – City of Calgary',
    attribution: 'Contains information licensed under the Open Government Licence – City of Calgary', link: 'https://data.calgary.ca/Transportation-Transit/Traffic-Cameras/k7p9-kppz',
  },
  {
    ...town, id: 'usgs-rivers', name: 'US river cameras', owner: 'US Geological Survey', area: US,
    provides: 'Pictures of rivers and streams across the United States', licence: PUBLIC_DOMAIN,
    attribution: 'Picture from the US Geological Survey', link: 'https://apps.usgs.gov/hivis/',
  },
  {
    ...town, id: 'noaa-buoys', name: 'Ocean buoy cameras', owner: 'NOAA', area: NORTH_AMERICA,
    provides: 'Pictures of the sea and sky from buoys off North America', licence: PUBLIC_DOMAIN,
    attribution: 'Picture from NOAA’s National Data Buoy Center', link: 'https://www.ndbc.noaa.gov/buoycams.shtml',
  },
];

const bySrc = new Map(sources.map((s) => [s.id, s]));
/** What a source the helper copies mostly looks at. */
export const settingOf = (sourceId: string): CameraSetting => bySrc.get(sourceId)?.setting ?? 'town';

const NOTE = 'The newest picture. Many have the time printed on them';

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const secure = (v: unknown) => (/^https:\/\//.test(str(v)) ? str(v) : '');

/** The cells there are cameras in. */
export function parseIndex(json: unknown): ReadonlySet<string> {
  const { cells } = (json ?? {}) as Obj;
  return new Set(Array.isArray(cells) ? cells.filter((c): c is string => typeof c === 'string') : []);
}

/** A cell's camera places. Sources this app does not know are left out. */
export function parseCell(json: unknown): CameraSite[] {
  const list = ((json ?? {}) as Obj).places;
  return (Array.isArray(list) ? list : []).flatMap((p: unknown): CameraSite[] => {
    if (!Array.isArray(p)) return [];
    const src = bySrc.get(str(p[1]));
    const lat = num(p[3]), lon = num(p[4]);
    if (!src || !str(p[0]) || lat === null || lon === null) return [];
    const id = `${src.id}:${str(p[0])}`;
    const link = secure(p[7]) || src.link;
    const views = (Array.isArray(p[8]) ? p[8] : []).flatMap((v: unknown, i) => (Array.isArray(v) && secure(v[0])
      ? [{ id: `${id}:${i}`, caption: str(v[1]), orientation: str(v[2]), imageUrl: secure(v[0]), link, credit: '' }]
      : []));
    if (!views.length) return [];
    return [{
      id, name: str(p[2]), sourceId: src.id, lat, lon, elevation: num(p[5]), owner: str(p[6]) || src.owner, note: NOTE,
      attribution: src.attribution, ...(src.pictureOpensSource ? { pictureOpensSource: true } : {}), views,
    }];
  });
}

async function getJson(path: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${BASE}/${path}`);
  // Not there: the helper has copied nothing yet, or dropped the cell since.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Camera helper: HTTP ${res.status}`);
  return res.json();
}

export const fetchIndex = async (fetchFn: typeof fetch = fetch) => parseIndex(await getJson('index.json', fetchFn));
export const fetchCell = async (key: string, fetchFn: typeof fetch = fetch) => parseCell(await getJson(`${key}.json`, fetchFn));
