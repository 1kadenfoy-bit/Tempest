// Adapter: ECCC's analysis of the snow on the ground (CaLDAS, the land surface
// analysis of its National Surface and River Prediction System), through GeoMet.
//
// Checked Dec 25, 2026 from the build machine:
// - Layer CaLDAS-NSRPS_2.5km_SnowDepth (WMS and WCS), metres, 2.5 km, Canada
//   and the northern US. A new analysis every 3 hours, out about 6 hours
//   later; GeoMet offers the newest hour only (the layer's `time`), and an
//   hour it does not have comes back as a small XML refusal with HTTP 200.
// - WCS answers a GeoTIFF of 32-bit floats like the air quality model's
//   (geotiff.ts), CORS *, about 1 kB per 250 squares; no data is not a number.
// - WMS GetCapabilities with `layer=` names the hour.
// Online only: GeoMet asks not to be bulk-copied.
import { CANADA } from '../../core/sources/areas';
import { readGeoTiff } from './geotiff';

export const source = {
  id: 'eccc-caldas',
  name: 'ECCC snow on the ground (CaLDAS)',
  provides: 'How deep the snow lies now, the Snow layer’s starting point in Canada, 2.5 km',
  baseUrl: 'https://geo.weather.gc.ca/geomet',
  licence: 'Open Government Licence – Canada',
  attribution: 'Contains information from Environment and Climate Change Canada (CaLDAS-NSRPS)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_nsrps/readme_nsrps_en/',
  kind: 'snow-analysis',
  variables: ['snow_depth'],
  area: CANADA,
  time: { kind: 'observed', pastHours: 0, stepMinutes: 180, perDay: 8 },
  gridKm: 2.5,
  offline: false,
} as const;

export const LAYER = 'CaLDAS-NSRPS_2.5km_SnowDepth';

export interface SnowAnalysis { time: Date; bbox: [number, number, number, number]; nx: number; ny: number; /** Metres, rows south to north; NaN where there is none. */ depths: Float32Array }

export const capabilitiesUrl = (): string => `${source.baseUrl}?service=WMS&version=1.3.0&request=GetCapabilities&layer=${LAYER}`;

/** The hour the newest analysis stands for. */
export function parseTime(xml: string): Date {
  const at = xml.indexOf(`<Name>${LAYER}</Name>`);
  const text = at < 0 ? undefined : /<Dimension name="time"[^>]*default="([^"]+)"/.exec(xml.slice(at))?.[1];
  const t = new Date(text ?? NaN);
  if (Number.isNaN(t.getTime())) throw new Error('GeoMet names no hour for the snow on the ground');
  return t;
}

export async function fetchTime(fetchFn: typeof fetch = fetch): Promise<Date> {
  const res = await fetchFn(capabilitiesUrl(), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseTime(await res.text());
}

export function coverageUrl(bbox: readonly [number, number, number, number], nx: number, ny: number, time: Date): string {
  const [w, s, e, n] = bbox;
  return `${source.baseUrl}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${LAYER}`
    + `&subset=lat(${s},${n})&subset=long(${w},${e})&scalesize=long(${nx}),lat(${ny})`
    + `&format=image/tiff&time=${time.toISOString().replace('.000Z', 'Z')}`;
}

export function parseCoverage(buf: ArrayBuffer, time: Date): SnowAnalysis {
  const r = readGeoTiff(buf), depths = new Float32Array(r.width * r.height);
  for (let j = 0; j < r.height; j++) for (let i = 0; i < r.width; i++) {
    const v = r.data[(r.height - 1 - j) * r.width + i]!;
    depths[j * r.width + i] = v >= 0 && v < 100 ? v : NaN;
  }
  return { time, bbox: [r.west, r.north - r.height * r.dy, r.west + r.width * r.dx, r.north], nx: r.width, ny: r.height, depths };
}

/** The snow on the ground over a box, at the newest hour. */
export async function fetchSnow(bbox: readonly [number, number, number, number], nx: number, ny: number, time: Date, fetchFn: typeof fetch = fetch): Promise<SnowAnalysis> {
  const res = await fetchFn(coverageUrl(bbox, nx, ny, time), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseCoverage(await res.arrayBuffer(), time);
}
