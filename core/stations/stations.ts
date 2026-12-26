// Weather stations: what was measured, as measured. Pure functions, no UI, no
// provider. Adapters turn each network's answers into these shapes; the
// overlay asks only for these. Values stay in the app's metric units (°C,
// km/h, mm, cm, m) and are turned into text by core/units/format.ts.
import { compass } from '../wind/wind';
import { formatCm, formatDegrees, formatMm, formatSpeed, formatWaterNumber, unitLabel } from '../units/format';

/** One station, from whichever network runs it. */
export interface Station {
  /** Unique across networks: "<source id>:<the network's own id>". */
  id: string;
  name: string;
  /** Who runs the station, in its own words ("MSC", "BC-FOR", "Avalanche Canada"…). */
  provider: string;
  /** The adapter it came through (its `source.id`), for credits and links. */
  sourceId: string;
  lat: number;
  lon: number;
  /** Metres above sea level, when the network gives it. */
  elevation: number | null;
  /** The attribution the network asks for, word for word. */
  attribution: string;
  /** Where the network publishes it. */
  link: string;
}

/** One reading (one hour, for the networks used now). Missing values are null, never zero. */
export interface StationObservation {
  time: Date;
  /** °C. */
  airTemp: number | null;
  /** km/h, the network's average. */
  windSpeed: number | null;
  /** Degrees the wind blows from. */
  windDir: number | null;
  /** km/h, the highest the network reports for the period. */
  gust: number | null;
  /** mm in the past hour. */
  precip1h: number | null;
  /** cm on the ground. */
  snowDepth: number | null;
  /** Relative humidity, %. */
  humidity: number | null;
  /** How far one can see, km. Airports report it only up to a limit (10 to 24 km). */
  visibility: number | null;
  /** m, the average of the highest third of the waves ("significant wave height"). Buoys. */
  waveHeight: number | null;
  /** s, the time between the waves that carry the most energy. Buoys. */
  wavePeriod: number | null;
  /** °C, the water near its surface. */
  waterTemp: number | null;
  /** m above the chart's zero (Canada's charts', or the US's MLLW), as a tide gauge measures it. */
  waterLevel: number | null;
}

/** What a station on land has no instrument for. */
export const NOT_AT_SEA = { waveHeight: null, wavePeriod: null, waterTemp: null, waterLevel: null } as const;
/** For networks that measure one thing only. */
export const NOTHING_MEASURED = { airTemp: null, windSpeed: null, windDir: null, gust: null, precip1h: null, snowDepth: null, humidity: null, visibility: null, ...NOT_AT_SEA } as const;

/** A station with its newest reading (null when none came back). */
export interface StationLatest {
  station: Station;
  latest: StationObservation | null;
  /** The readings before it, where they came along: the newest does not always hold everything the station measures. */
  observations?: readonly StationObservation[] | undefined;
}

/** A reading older than this is stale: shown, dimmed, with its age. Hourly stations report within minutes of the hour. */
export const STALE_MS = 2 * 3_600_000;

export function isStale(obs: StationObservation | null, now: Date): boolean {
  return !obs || now.getTime() - obs.time.getTime() > STALE_MS;
}

/** Newest first per station: the newest reading that has anything in it. */
export function newest(observations: readonly StationObservation[]): StationObservation | null {
  let best: StationObservation | null = null;
  for (const o of observations) {
    if (!hasValues(o)) continue;
    if (!best || o.time.getTime() > best.time.getTime()) best = o;
  }
  return best;
}

export function hasValues(o: StationObservation): boolean {
  return o.airTemp !== null || o.windSpeed !== null || o.windDir !== null || o.gust !== null || o.precip1h !== null || o.snowDepth !== null || o.humidity !== null || o.visibility !== null
    || o.waveHeight !== null || o.wavePeriod !== null || o.waterTemp !== null || o.waterLevel !== null;
}

/** Oldest first, one reading per time (the later in the list wins), for charts. */
export function timeline(observations: readonly StationObservation[]): StationObservation[] {
  const byTime = new Map<number, StationObservation>();
  for (const o of observations) byTime.set(o.time.getTime(), o);
  return [...byTime.values()].sort((a, b) => a.time.getTime() - b.time.getTime());
}

/**
 * One reading per clock hour, oldest first, for networks that report every 5
 * to 30 minutes: the hour's last reading as measured, with the hour's highest
 * gust and its last hourly precipitation (which only some reports carry), so
 * a chart that adds up hourly amounts counts each once.
 */
export function hourly(observations: readonly StationObservation[]): StationObservation[] {
  const byHour = new Map<number, StationObservation>();
  for (const o of timeline(observations)) {
    if (!hasValues(o)) continue;
    const h = Math.floor(o.time.getTime() / 3_600_000);
    const had = byHour.get(h);
    byHour.set(h, had ? {
      ...o,
      gust: had.gust === null ? o.gust : o.gust === null ? had.gust : Math.max(had.gust, o.gust),
      precip1h: o.precip1h ?? had.precip1h,
    } : o);
  }
  return [...byHour.values()];
}

/** Whether two stations of different networks are the same one, listed twice. */
export function samePlace(a: { lat: number; lon: number }, b: { lat: number; lon: number }, km: number): boolean {
  return Math.abs(a.lat - b.lat) < 0.1 && distanceKm(a, b) < km;
}

/**
 * Which of many stations to show so their markers do not cover each other:
 * the highest first (mountains are what the app is for), each at least
 * `minPx` on screen from every marker already there, `max` in all. The ones
 * `kept` says are on screen already come before the rest, so a moved map does
 * not trade one station for its neighbour.
 */
export function spread<T extends { lat: number; lon: number; elevation: number | null }>(
  stations: readonly T[],
  taken: readonly { lat: number; lon: number }[],
  project: (s: { lat: number; lon: number }) => { x: number; y: number },
  minPx: number,
  max: number,
  kept: (s: T) => boolean = () => false,
): T[] {
  const spots = taken.map(project);
  const out: T[] = [];
  for (const s of [...stations].sort((a, b) => Number(kept(b)) - Number(kept(a)) || (b.elevation ?? -1e4) - (a.elevation ?? -1e4))) {
    if (out.length >= max) break;
    const p = project(s);
    if (spots.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < minPx)) continue;
    spots.push(p);
    out.push(s);
  }
  return out;
}

export interface MarkerLabel {
  text: string;
  /** Degrees to turn an up-pointing arrow so it points where the wind blows to; null for no arrow. */
  arrow: number | null;
  /** Spoken form, for the marker's button. */
  spoken: string;
}

interface ReadingKind {
  /**
   * How far before a station's newest reading this one is looked for. Some
   * networks send rain, or snow depth, with only some of their reports.
   */
  backH: number;
  /** Only stations in or by the water measure it: the land's networks are not asked. */
  atSea?: true;
  /** The tiny label beside the marker; null when the reading does not hold it. */
  label(o: StationObservation): MarkerLabel | null;
}

/**
 * The readings a layer can ask the stations for (Kaden, Dec 26 2026: "on
 * precip layer. Every weather station that has precip is visible on the map.
 * Same for tides or wind"). A layer names one in its `stationReading` trait;
 * a station counts when its own readings hold it.
 */
const READINGS = {
  air: {
    backH: 2,
    label: (o) => (o.airTemp === null ? null : { text: formatDegrees(o.airTemp, false), arrow: null, spoken: `air ${formatDegrees(o.airTemp, false)}` }),
  },
  wind: {
    backH: 2,
    label(o) {
      if (o.windSpeed === null) return null;
      const calm = o.windSpeed < 0.5;
      const arrow = calm || o.windDir === null ? null : (o.windDir + 180) % 360;
      const from = o.windDir === null || calm ? '' : ` from ${compass(o.windDir)}`;
      return { text: formatSpeed(o.windSpeed, false), arrow, spoken: `wind ${formatSpeed(o.windSpeed)}${from}` };
    },
  },
  precip: {
    backH: 2,
    label: (o) => (o.precip1h === null ? null : { text: formatMm(o.precip1h), arrow: null, spoken: `${formatMm(o.precip1h)} in the past hour` }),
  },
  snow: {
    backH: 24,
    label: (o) => (o.snowDepth === null ? null : { text: formatCm(o.snowDepth), arrow: null, spoken: `${formatCm(o.snowDepth)} of snow on the ground` }),
  },
  waves: {
    backH: 2, atSea: true,
    label(o) {
      if (o.waveHeight === null) return null;
      const text = `${formatWaterNumber(o.waveHeight)} ${unitLabel('elevation')}`;
      return { text, arrow: null, spoken: `waves ${text}` };
    },
  },
  waterLevel: {
    backH: 2, atSea: true,
    label(o) {
      if (o.waterLevel === null) return null;
      const text = `${formatWaterNumber(o.waterLevel)} ${unitLabel('elevation')}`;
      return { text, arrow: null, spoken: `water at ${text}` };
    },
  },
} satisfies Record<string, ReadingKind>;

/** What a layer shows of the stations: one reading, or 'any' for every station, without a number. */
export type StationReading = keyof typeof READINGS | 'any';

/** Whether only stations in or by the water can show this. */
export const onlyAtSea = (reading: StationReading): boolean => reading !== 'any' && 'atSea' in READINGS[reading];

/** The tiny label beside a station's marker, or null when the reading does not hold what the layer shows. */
export function markerLabel(obs: StationObservation | null, reading: StationReading | null): MarkerLabel | null {
  return obs && reading && reading !== 'any' ? READINGS[reading].label(obs) : null;
}

/**
 * The reading a layer's marker stands for: the station's newest that holds
 * what the layer shows. Null when the station does not measure it: it is not
 * on that layer's map.
 */
export function readingFor(s: StationLatest, reading: StationReading | null): StationObservation | null {
  if (!s.latest || !reading) return null;
  if (reading === 'any' || markerLabel(s.latest, reading)) return s.latest;
  const from = s.latest.time.getTime() - READINGS[reading].backH * 3_600_000;
  return newest((s.observations ?? []).filter((o) => o.time.getTime() >= from && markerLabel(o, reading)));
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Box = [west: number, south: number, east: number, north: number];

/** Whole-degree cells covering a box, west to east then south to north: what station lists are asked for and cached by. */
export function cellsFor(box: Box, size = 1): Box[] {
  const out: Box[] = [];
  const w = Math.floor(box[0] / size) * size, s = Math.floor(box[1] / size) * size;
  for (let y = s; y < box[3]; y += size) {
    for (let x = w; x < box[2]; x += size) out.push([x, y, x + size, y + size]);
  }
  return out;
}

export function inBox(p: { lat: number; lon: number }, box: Box): boolean {
  return p.lon >= box[0] && p.lon <= box[2] && p.lat >= box[1] && p.lat <= box[3];
}
