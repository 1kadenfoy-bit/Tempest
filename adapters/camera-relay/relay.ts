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
// The same evening Kaden asked for "all of Canadas cameras", Kyrgyzstan, Japan
// and the whole Alps: the other provinces (from Esri Canada's public copies
// of their lists; Newfoundland and Labrador's needs a key), Vancouver, and the sources from feratel on below. In
// Japan every picture has its own address with its time in it (`pictureTimes`).
import type { CameraSetting, CameraSite } from '../../core/cameras/cameras';
import type { Area } from '../../core/sources/area';
import { ALBERTA, BC, NORTH_AMERICA, ONTARIO, US } from '../../core/sources/areas';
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
  /** Each picture has its own address: TIME in it stands for when it was taken, on Japan's clock. */
  pictureTimes?: { everyMin: number; readyAfterMin: number };
};

/** A state, a county or a city, as a box round it. */
const around = (name: string, w: number, s: number, e: number, n: number): Area => ({ name, rings: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const CALIFORNIA = around('California', -124.6, 32.4, -114.0, 42.1);
const JAPAN = around('Japan', 122.5, 24, 146, 45.7);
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
    ...mountain, id: 'feratel', name: 'feratel cameras', owner: 'feratel', area: around('The Alps and around', -4, 36, 21, 55), pictureOpensSource: true,
    provides: 'Pictures from lifts, peaks and valleys all over the Alps and beyond', licence: 'CC0 (Open Data Hub South Tyrol)',
    attribution: 'Picture from feratel, through the Open Data Hub', link: 'https://www.feratel.com/webcams.html',
  },
  {
    ...mountain, id: 'dolomites', name: 'Dolomites cameras', owner: 'Open Data Hub', area: around('South Tyrol and the Dolomites', 9.5, 45, 13, 47.2),
    provides: 'Pictures from ski areas and the Brenner motorway in South Tyrol and the Dolomites', licence: 'CC0 (Open Data Hub South Tyrol)',
    attribution: 'Picture through the Open Data Hub South Tyrol', link: 'https://opendatahub.com/',
  },
  {
    ...mountain, id: 'slovenia', name: 'Slovenian Environment Agency cameras', owner: 'ARSO', area: around('Slovenia', 13.3, 45.4, 16.7, 46.9),
    provides: 'Pictures from weather stations in Slovenia', licence: 'Free to reuse when the source is named',
    attribution: 'Picture from the Slovenian Environment Agency (ARSO)', link: 'https://meteo.arso.gov.si/',
  },
  {
    ...mountain, id: 'kyrgyzstan', name: 'Kyrgyzstan cameras', owner: 'ElCat', area: around('Kyrgyzstan', 69.2, 39.1, 80.3, 43.3),
    provides: 'Pictures of passes, valleys, ski bases and towns in Kyrgyzstan', licence: '© ElCat: may be shown elsewhere with its name and a link to its page',
    attribution: 'Picture from ElCat LLC (kg.camera)', link: 'https://kg.camera/en',
  },
  {
    ...mountain, id: 'jp-volcanoes', name: 'Japan’s volcano cameras', owner: 'Japan Meteorological Agency', area: JAPAN, pictureTimes: { everyMin: 2, readyAfterMin: 2 },
    provides: 'Pictures of Japan’s volcanoes, taken every two minutes', licence: 'Public Data License 1.0 (Japan)',
    attribution: '出典：気象庁ホームページ (Japan Meteorological Agency website)', link: 'https://www.data.jma.go.jp/vois/data/obs/volcam/volcam.php',
  },
  {
    ...road, id: 'jp-highways', name: 'Japan’s national highway cameras', owner: 'MLIT Japan', area: JAPAN, pictureTimes: { everyMin: 5, readyAfterMin: 4 },
    provides: 'Pictures of Japan’s national highways and passes', licence: 'Public Data License 1.0 (Japan)',
    attribution: '出典：国土交通省ウェブサイト (website of Japan’s Ministry of Land, Infrastructure, Transport and Tourism)', link: 'https://www.road-info-prvs.mlit.go.jp/roadinfo/pc/',
  },
  {
    ...road, id: 'sk-highways', name: 'Saskatchewan highway cameras', owner: 'Highway Hotline', area: around('Saskatchewan', -110, 49, -101.3, 60),
    provides: 'Pictures of Saskatchewan’s highways', licence: 'Public map layer of the Saskatchewan Highway Hotline',
    attribution: 'Picture from the Saskatchewan Highway Hotline', link: 'https://hotline.gov.sk.ca/',
  },
  {
    ...road, id: 'ns-highways', name: 'Nova Scotia highway cameras', owner: 'Nova Scotia Public Works', area: around('Nova Scotia', -66.5, 43.3, -59.6, 47.1),
    provides: 'Pictures of Nova Scotia’s highways', licence: 'Crown copyright, Government of Nova Scotia: each picture is shown from its own address, never stored',
    attribution: 'Picture from the Government of Nova Scotia', link: 'https://novascotia.ca/tran/cameras/',
  },
  {
    ...road, id: 'on-511', name: 'Ontario highway cameras', owner: 'Ontario 511', area: ONTARIO,
    provides: 'Pictures of Ontario’s highways', licence: 'Open Government Licence – Ontario',
    attribution: 'Contains information licensed under the Open Government Licence – Ontario', link: 'https://511on.ca/',
  },
  {
    ...road, id: 'ab-511', name: 'Alberta highway cameras', owner: '511 Alberta', area: ALBERTA,
    provides: 'Pictures of Alberta’s highways', licence: '© Government of Alberta: free to reproduce for personal and non-commercial use',
    attribution: 'Picture from 511 Alberta', link: 'https://511.alberta.ca/',
  },
  {
    ...road, id: 'mb-511', name: 'Manitoba highway cameras', owner: 'Manitoba 511', area: around('Manitoba', -102.1, 48.9, -88.9, 60),
    provides: 'Pictures of Manitoba’s highways', licence: 'OpenMB Information and Data Use Licence; public map layer of Manitoba 511 and Esri Canada',
    attribution: 'Contains information licensed under the OpenMB Information and Data Use Licence', link: 'https://www.manitoba511.ca/',
  },
  {
    ...road, id: 'nb-511', name: 'New Brunswick highway cameras', owner: 'NB 511', area: around('New Brunswick', -69.1, 44.5, -63.7, 48.1),
    provides: 'Pictures of New Brunswick’s highways', licence: '© Government of New Brunswick; public map layer of NB 511 and Esri Canada',
    attribution: 'Picture from NB 511', link: 'https://511.gnb.ca/',
  },
  {
    ...road, id: 'nl-511', name: 'Newfoundland and Labrador highway cameras', owner: '511 NL', area: around('Newfoundland and Labrador', -67.9, 46.5, -52.5, 60.5),
    provides: 'Pictures of highways in Newfoundland and Labrador', licence: '© Government of Newfoundland and Labrador; 511 NL’s public service for developers',
    attribution: 'Picture from 511 NL', link: 'https://511nl.ca/',
  },
  {
    ...road, id: 'yt-511', name: 'Yukon highway cameras', owner: '511 Yukon', area: around('Yukon', -141.1, 59.9, -123.7, 69.8),
    provides: 'Pictures of Yukon’s highways', licence: '© Government of Yukon; public map layer of 511 Yukon and Esri Canada',
    attribution: 'Picture from 511 Yukon', link: 'https://511yukon.ca/',
  },
  {
    ...town, id: 'vancouver', name: 'Vancouver cameras', owner: 'City of Vancouver', area: BC,
    provides: 'Pictures of crossings and bridges in Vancouver', licence: 'Open Government Licence – Vancouver',
    attribution: 'Contains information licensed under the Open Government Licence – Vancouver', link: 'https://trafficcams.vancouver.ca/',
  },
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

const MINUTE = 60_000, JAPAN_CLOCK = 9 * 60 * MINUTE;
/** The newest addresses of a camera whose pictures each have one: 20261223081200 where TIME stands. */
const timed = (address: string, { everyMin, readyAfterMin }: NonNullable<CameraSource['pictureTimes']>) => (now: Date): string[] => {
  const step = everyMin * MINUTE, newest = Math.floor((now.getTime() - readyAfterMin * MINUTE) / step) * step;
  return Array.from({ length: 5 }, (_, i) => address.replace('TIME', new Date(newest - i * step + JAPAN_CLOCK).toISOString().slice(0, 19).replace(/\D/g, '')));
};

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
      ? [{ id: `${id}:${i}`, caption: str(v[1]), orientation: str(v[2]), imageUrl: src.pictureTimes ? timed(secure(v[0]), src.pictureTimes) : secure(v[0]), link, credit: '' }]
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
