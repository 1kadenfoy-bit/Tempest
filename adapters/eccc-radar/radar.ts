// Adapter: ECCC's North American radar composite on MSC GeoMet (WMS). An
// "image" source: GeoMet draws the pictures in ECCC's own colours; the phone
// redraws each colour in the app's rain, mixed and snow colours
// (`colourMeanings`, Kaden Dec 15 2026), changing nothing else.
//
// Checked Nov 17, 2026 (docs/05-data-sources.md, "Radar"):
// - Layers: RADAR_1KM_RRAI (rain rate, mm/h), RADAR_1KM_RSNO (snow rate,
//   cm/h), Radar_1km_SfcPrecipType (surface precipitation type, 12 classes),
//   RADAR_COVERAGE_RRAI.INV (everything outside radar range).
// - Time: each layer's GetCapabilities gives `start/end/PT6M`, the last 3 hours
//   every 6 minutes (31 frames). The type product runs one frame behind.
// - CORS `*` on GetCapabilities, GetMap, GetFeatureInfo and GetLegendGraphic.
//   Cache-Control max-age=360 (one frame).
// - GetFeatureInfo (JSON) at a point: rates give the exact 1 km pixel (value 0,
//   class "Undetected" when nothing is seen; `{}` outside radar range). The
//   type product answers with the nearest precipitating pixel, which can be
//   20 km away, so its answer is used only when it is next to the pin.
// - ECCC's usage policy prohibits bulk downloading of WMS tiles: online only.

import { CANADA_AND_US } from '../../core/sources/areas';

export const source = {
  id: 'eccc-radar',
  name: 'ECCC radar composite',
  provides: 'Radar: precipitation seen in the last 3 hours, every 6 minutes',
  baseUrl: 'https://geo.weather.gc.ca/geomet',
  licence: 'Open Government Licence – Canada',
  attribution: 'Contains information from Environment and Climate Change Canada (radar composite)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/obs_radar/readme_radar_geomet_en',
  terms: 'Bulk downloading of GeoMet map tiles is prohibited, so radar is shown online only and is never saved.',
  kind: 'radar',
  variables: ['radar rain rate', 'radar snow rate', 'radar precipitation type'],
  // The North American composite: its published box is 170° W to 50° W, 17° N to 67° N (GetCapabilities, Dec 3, 2026).
  area: CANADA_AND_US,
  time: { kind: 'observed', pastHours: 3, stepMinutes: 6 },
  gridKm: 1,
  offline: false,
} as const;

/** What the Radar layer can show; one at a time, chosen in its settings. */
export type RadarShown = 'type' | 'rain' | 'snow';

/**
 * A legend as ECCC draws it, copied from its GetLegendGraphic images on
 * Nov 17, 2026 (fixtures/legend-*.png; a unit test checks each colour against
 * them). A ramp lists its colours low to high, evenly spaced as in ECCC's bar.
 */
export type ImageLegend =
  | { kind: 'ramp'; colors: string[]; low: number; high: number; unit: 'mm/h' | 'cm/h' }
  | { kind: 'classes'; groups: { label: string; colors: string[] }[] };

/** ECCC's rate ramp (styles Radar-Rain_14colors and Radar-Snow_14colors share it), lowest first. */
const RATE_COLORS = [
  '#98cbfe', '#0098fe', '#00fe66', '#00cb00', '#009800', '#006600', '#fefe00', '#fecb00',
  '#fe9800', '#fe6600', '#fe0000', '#fe0298', '#9833cb', '#660098', '#33004d',
];

export interface RadarProduct {
  layer: string;
  style: string;
  legend: ImageLegend;
  /** The rate's unit at a point, or null for the type product. */
  unit: 'mm/h' | 'cm/h' | null;
}

export const PRODUCTS: Record<RadarShown, RadarProduct> = {
  type: {
    layer: 'Radar_1km_SfcPrecipType',
    style: 'SfcPrecipType_Dis',
    unit: null,
    // Light, moderate, heavy (left to right), as in ECCC's legend.
    legend: {
      kind: 'classes',
      groups: [
        { label: 'Snow', colors: ['#7fdfeb', '#47a4f0', '#0000e0'] },
        { label: 'Mixed', colors: ['#e0bde6', '#c36dd2', '#9b27af'] },
        { label: 'Rain', colors: ['#9afd9a', '#00cb00', '#008000'] },
        { label: 'Freezing', colors: ['#fecbc8', '#fe1e0d'] },
        { label: 'Hail', colors: ['#fec007'] },
      ],
    },
  },
  rain: { layer: 'RADAR_1KM_RRAI', style: 'Radar-Rain_14colors', unit: 'mm/h', legend: { kind: 'ramp', colors: RATE_COLORS, low: 0.1, high: 200, unit: 'mm/h' } },
  snow: { layer: 'RADAR_1KM_RSNO', style: 'Radar-Snow_14colors', unit: 'cm/h', legend: { kind: 'ramp', colors: RATE_COLORS, low: 0.1, high: 20, unit: 'cm/h' } },
};

/**
 * What each of ECCC's picture colours means, so the phone can redraw the picture in the app's own
 * rain, mixed and snow colours (Kaden, Dec 15 2026: radar in the same colours as Precipitation).
 * Rates: the 15 colours stand for rates spread evenly (on a log scale) from the legend's low to
 * high end, as ECCC's legend bar shows them. Type: light, moderate and heavy read as 0.5, 2 and
 * 6 mm/h of water; freezing rain is shown as mixed, hail as heavy rain.
 */
export interface ColourMeaning { color: string; type: 'rain' | 'mixed' | 'snow'; rate: number }
export function colourMeanings(shown: RadarShown): ColourMeaning[] {
  const legend = PRODUCTS[shown].legend;
  if (legend.kind === 'ramp') {
    const n = legend.colors.length;
    const type = shown === 'snow' ? 'snow' : 'rain';
    return legend.colors.map((color, k) => ({ color, type, rate: legend.low * (legend.high / legend.low) ** (k / (n - 1)) }));
  }
  const steps = [0.5, 2, 6];
  const kinds: Record<string, ColourMeaning['type']> = { Snow: 'snow', Mixed: 'mixed', Rain: 'rain', Freezing: 'mixed', Hail: 'rain' };
  return legend.groups.flatMap((g) => g.colors.map((color, k) => ({ color, type: kinds[g.label] ?? 'rain', rate: g.label === 'Hail' ? 6 : steps[k] ?? 6 })));
}

/** Outside radar range, as a grey veil (ECCC's own style), so gaps never read as dry. */
export const COVERAGE = { layer: 'RADAR_COVERAGE_RRAI.INV', style: 'Radar-Coverage_Inv-DarkGray' } as const;
/** The rain-rate layer: the exact pixel at a point, and whether the point is in range. */
const PROBE = PRODUCTS.rain.layer;

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');

export function capabilitiesUrl(layer: string): string {
  return `${source.baseUrl}?${new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetCapabilities', layer })}`;
}

/** ISO 8601 duration ("PT6M", "PT1H", "PT10M") in milliseconds. */
export function durationMs(d: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d.trim());
  if (!m) return NaN;
  const [, day, h, min, s] = m.map((x) => Number(x ?? 0));
  return (((day! * 24 + h!) * 60 + min!) * 60 + s!) * 1000;
}

/** A WMS time dimension's text: "start/end/PT6M", a comma list of those, or of single times. */
export function expandTimes(text: string): Date[] {
  const out: Date[] = [];
  for (const part of text.split(',').map((x) => x.trim()).filter(Boolean)) {
    const [a, b, step] = part.split('/');
    if (b && step) {
      const from = Date.parse(a!), to = Date.parse(b), ms = durationMs(step);
      if (!Number.isFinite(from) || !Number.isFinite(to) || !(ms > 0)) continue;
      for (let t = from; t <= to && out.length < 10_000; t += ms) out.push(new Date(t));
    } else {
      const t = Date.parse(a!);
      if (Number.isFinite(t)) out.push(new Date(t));
    }
  }
  return out.sort((x, y) => x.getTime() - y.getTime());
}

/** The times a layer holds, from GetCapabilities XML (its own <Layer>'s time dimension). */
export function parseTimes(xml: string, layer: string): Date[] {
  const at = xml.indexOf(`<Name>${layer}</Name>`);
  if (at < 0) return [];
  const rest = xml.slice(at);
  const m = /<Dimension\s+name="time"[^>]*>([^<]*)<\/Dimension>/.exec(rest);
  return m ? expandTimes(m[1]!) : [];
}

/** The frames ECCC holds now for a layer, oldest first. */
export async function fetchFrames(layer: string, fetchFn: typeof fetch = fetch): Promise<Date[]> {
  const res = await fetchFn(capabilitiesUrl(layer));
  if (!res.ok) throw new Error(`radar times: HTTP ${res.status}`);
  const times = parseTimes(await res.text(), layer);
  if (!times.length) throw new Error('radar times: none listed');
  return times;
}

/** The composite's published box: west, south, east, north (GetCapabilities, Dec 3, 2026). */
export const PICTURE_BOX = [-170, 17, -50, 67] as const;

/** Half the width of the EPSG:3857 world, in its metres. */
const HALF_WORLD = 20_037_508.342789244;

/**
 * One frame's picture over a box of the map (Web Mercator, 0 to 1 across the world: west x, north y, east x, south
 * y), `width` by `height` pixels. GeoMet draws up to 16384 pixels a side and takes about a second an answer whatever
 * the size (Dec 24, 2026), so one picture for the screen comes far sooner than the screen in tiles.
 */
export function pictureUrl(layer: string, style: string, time: Date, box: readonly [number, number, number, number], width: number, height: number): string {
  const x = (v: number) => ((2 * v - 1) * HALF_WORLD).toFixed(2), y = (v: number) => ((1 - 2 * v) * HALF_WORLD).toFixed(2);
  return `${source.baseUrl}?${new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetMap', layers: layer, styles: style, crs: 'EPSG:3857',
    bbox: [x(box[0]), y(box[3]), x(box[2]), y(box[1])].join(','),
    width: String(width), height: String(height), format: 'image/png', transparent: 'true', time: iso(time),
  })}`;
}

export function featureInfoUrl(layer: string, lat: number, lon: number, time: Date): string {
  const d = 0.01;
  const params = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetFeatureInfo', layers: layer, query_layers: layer,
    crs: 'EPSG:4326', bbox: [lat - d, lon - d, lat + d, lon + d].map((v) => v.toFixed(5)).join(','), width: '3', height: '3', i: '1', j: '1',
    info_format: 'application/json', time: iso(time),
  });
  return `${source.baseUrl}?${params}`;
}

/** One GetFeatureInfo answer: null when the point is outside radar range (`{}` or no feature). */
export interface FeatureInfo { value: number; cls: string; lon: number; lat: number }
export function parseFeatureInfo(json: unknown): FeatureInfo | null {
  const f = (json as { features?: { geometry?: { coordinates?: unknown }; properties?: { value?: unknown; class?: unknown } }[] })?.features?.[0];
  const v = f?.properties?.value;
  const c = f?.geometry?.coordinates;
  if (typeof v !== 'number' || !Number.isFinite(v) || !Array.isArray(c)) return null;
  return { value: v, cls: typeof f?.properties?.class === 'string' ? f.properties.class : '', lon: Number(c[0]), lat: Number(c[1]) };
}

/** ECCC's class name in plain words, nothing else changed: "LightRain" → "Light rain". */
export function classWords(cls: string): string {
  const words = cls.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1).toLowerCase() : '';
}

/** Kilometres between two points (small distances). */
function km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = (lon2 - lon1) * 111.32 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  const y = (lat2 - lat1) * 110.57;
  return Math.hypot(x, y);
}
/** The type product's nearest-pixel answer counts only this close to the pin (its pixels are 1 km). */
export const TYPE_NEAR_KM = 1.5;

/** What one radar frame shows at a point. */
export interface RadarPoint {
  /** False outside radar range; null when the service could not say. */
  covered: boolean | null;
  detected: boolean;
  /** The rate as ECCC gives it, in `unit`; null for the type product. */
  rate: number | null;
  unit: 'mm/h' | 'cm/h' | null;
  /** ECCC's class in plain words ("Light rain"), when the product has one. */
  kind: string | null;
  /** How hard: the rate pixel at the point, in `amountUnit` (the rain-rate pixel, mm/h, for the type product). */
  amount: number | null;
  amountUnit: 'mm/h' | 'cm/h' | null;
}

async function info(layer: string, lat: number, lon: number, time: Date, fetchFn: typeof fetch): Promise<FeatureInfo | null> {
  const res = await fetchFn(featureInfoUrl(layer, lat, lon, time));
  if (!res.ok) throw new Error(`radar point: HTTP ${res.status}`);
  return parseFeatureInfo(await res.json());
}

/**
 * The frame's value at a point. Rates: one question. Type: the rain-rate
 * pixel says whether the point is in range and whether anything is seen
 * there; the type product then names it when its answer is at the pin.
 */
export async function radarAt(shown: RadarShown, lat: number, lon: number, time: Date, fetchFn: typeof fetch = fetch): Promise<RadarPoint> {
  const p = PRODUCTS[shown];
  if (p.unit) {
    const f = await info(p.layer, lat, lon, time, fetchFn);
    if (!f) return { covered: false, detected: false, rate: null, unit: p.unit, kind: null, amount: null, amountUnit: null };
    const rate = f.value > 0 ? f.value : 0;
    return { covered: true, detected: f.value > 0, rate, unit: p.unit, kind: null, amount: rate, amountUnit: p.unit };
  }
  // The type product runs a frame behind the rates; its first frame may have no rate frame.
  const probe = await info(PROBE, lat, lon, time, fetchFn).catch(() => undefined);
  if (probe === null) return { covered: false, detected: false, rate: null, unit: null, kind: null, amount: null, amountUnit: null };
  if (probe && probe.value <= 0) return { covered: true, detected: false, rate: null, unit: null, kind: null, amount: 0, amountUnit: 'mm/h' };
  const amount = probe ? probe.value : null;
  const amountUnit = probe ? 'mm/h' as const : null;
  const t = await info(p.layer, lat, lon, time, fetchFn);
  const near = t && km(lat, lon, t.lat, t.lon) <= TYPE_NEAR_KM ? t : null;
  if (!near) return { covered: probe ? true : null, detected: !!probe, rate: null, unit: null, kind: null, amount, amountUnit };
  return { covered: true, detected: true, rate: null, unit: null, kind: classWords(near.cls) || null, amount, amountUnit };
}
