// The tide stations that come with the app (public/tides/stations.bin, made by
// tools/tides/build-stations.mjs): reading the file, and finding stations by place.
import { tideAt, type Waves } from './predict';

export interface TideStation {
  name: string;
  lat: number;
  lon: number;
  /** The middle level above the chart's zero (m). */
  middle: number;
  waves: Waves;
}
export interface TideStations { names: string[]; list: TideStation[] }

export function readStations(buf: ArrayBuffer): TideStations {
  const view = new DataView(buf);
  if (buf.byteLength < 8 || view.getUint32(0, false) !== 0x54494445) throw new Error('not the tide stations file');
  const length = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, length))) as { waves: string[]; stations: [string, number, number, number, number, number][] };
  const total = head.stations.reduce((n, s) => n + s[4], 0), at = 8 + length;
  if (buf.byteLength !== at + total * 5) throw new Error('the tide stations file is cut short');
  let k = 0;
  const list = head.stations.map(([name, lat, lon, middle, count]): TideStation => {
    const which = new Uint8Array(buf, at + k, count), size = new Float32Array(count), delay = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      size[i] = view.getUint16(at + total + (k + i) * 2, true) / 1000;
      delay[i] = view.getUint16(at + total * 3 + (k + i) * 2, true) / 100;
    }
    k += count;
    return { name, lat, lon, middle: middle / 100, waves: { which, size, delay } };
  });
  return { names: head.waves, list: list.filter((s) => !tideless(s.lon, s.lat)) };
}

/** The Great Lakes and the St. Lawrence above Montréal: their gauges' few centimetres of moon are lost in what wind and weather do, so there is no tide to show. */
const TIDELESS = [[-92.5, 41, -75.8, 49.1], [-75.8, 44.2, -74.6, 45.2]] as const;
const tideless = (lon: number, lat: number): boolean => TIDELESS.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);

/** Kilometres between two places near each other. */
export function kmBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLon = ((bLon - aLon + 540) % 360) - 180;
  return Math.hypot(bLat - aLat, dLon * Math.cos((((aLat + bLat) / 2) * Math.PI) / 180)) * 111.32;
}

/** The station nearest a place. */
export function nearestStation(all: TideStations, lat: number, lon: number, but: (s: TideStation) => boolean = () => false): { station: TideStation; km: number } | null {
  let best: { station: TideStation; km: number } | null = null;
  for (const station of all.list) {
    if (Math.abs(station.lat - lat) > 12) continue;
    const km = kmBetween(lat, lon, station.lat, station.lon);
    if ((!best || km < best.km) && !but(station)) best = { station, km };
  }
  return best;
}

export const stationNamed = (all: TideStations, name: string, lat: number, lon: number): TideStation | null =>
  all.list.find((s) => s.name === name && kmBetween(lat, lon, s.lat, s.lon) < 60) ?? null;

/** The tide of a station at a time (ms), metres from its middle level, without the weather. */
export const stationTide = (all: TideStations, s: TideStation, t: number): number => tideAt(s.waves, all.names, t);
