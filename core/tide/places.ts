// The waters round Vancouver whose tide is not the open sea's: the Fraser and
// the Pitt River, Pitt Lake, Sechelt Inlet behind Skookumchuck Narrows, and
// Harrison Lake, which people take for tidal and is not. Outlines are drawn by
// hand, wide enough to hold the water, never seen. Everywhere else the
// nearest tide station speaks for the sea.
import { kmBetween } from './stations';

type Place = [lon: number, lat: number];

/** Whether a place is inside an outline. */
function inside(ring: readonly Place[], lon: number, lat: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
    if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

const PITT_LAKE: Place[] = [[-122.68, 49.345], [-122.55, 49.345], [-122.42, 49.45], [-122.42, 49.58], [-122.56, 49.58], [-122.68, 49.44]];
const SECHELT: Place[] = [[-123.80, 49.472], [-123.735, 49.472], [-123.62, 49.555], [-123.48, 49.66], [-123.62, 49.82], [-123.90, 49.82], [-123.955, 49.752], [-123.89, 49.70], [-123.86, 49.60], [-123.81, 49.53]];
const HARRISON: Place[] = [[-121.82, 49.285], [-121.70, 49.295], [-121.55, 49.55], [-121.95, 49.87], [-122.15, 49.80], [-121.98, 49.45]];

export interface Gauge { id: string; name: string; lat: number; lon: number }
/** The sea's own gauge at the river's mouth, which the others follow. */
export const MOUTH: Gauge = { id: '08MH028', name: 'Steveston', lat: 49.1245, lon: -123.1922 };
/** The gauges up the river the tide still reaches, from the sea up. */
export const GAUGES: readonly Gauge[] = [
  { id: '08MH126', name: 'Port Mann', lat: 49.2176, lon: -122.8258 },
  { id: '08MH035', name: 'Pitt River', lat: 49.2467, lon: -122.7315 },
  { id: '08MH044', name: 'Whonnock', lat: 49.1711, lon: -122.4742 },
  { id: '08MH024', name: 'Mission', lat: 49.1284, lon: -122.3031 },
];

/** The rivers' lines from New Westminster up, each corner with the gauge (or the sea, or the lake) whose level it has. */
type Corner = [lon: number, lat: number, of: string | null];
const FRASER: Corner[] = [[-122.91, 49.2, 'sea'], [-122.87, 49.215, null], [-122.8258, 49.2176, 'Port Mann'], [-122.77, 49.228, null], [-122.70, 49.195, null], [-122.62, 49.172, null], [-122.55, 49.168, null], [-122.4742, 49.1711, 'Whonnock'], [-122.42, 49.178, null], [-122.36, 49.14, null], [-122.3031, 49.1284, 'Mission'], [-122.24, 49.132, 'Mission']];
const PITT: Corner[] = [[-122.77, 49.228, 'Port Mann'], [-122.7315, 49.2467, 'Pitt River'], [-122.71, 49.29, null], [-122.655, 49.32, null], [-122.61, 49.35, 'Pitt Lake']];
/** Nearer than this to a river's line (km) is on the river. */
const RIVER_KM = 2;

/** Each corner's shares of the levels it lies between, by distance along the line. */
function shares(line: readonly Corner[]): Record<string, number>[] {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1]! + kmBetween(line[i - 1]![1], line[i - 1]![0], line[i]![1], line[i]![0]));
  return line.map(([, , of], i) => {
    if (of) return { [of]: 1 };
    let a = i, b = i;
    while (!line[a]![2]) a--;
    while (!line[b]![2]) b++;
    const f = (along[i]! - along[a]!) / (along[b]! - along[a]!);
    return { [line[a]![2]!]: 1 - f, [line[b]![2]!]: f };
  });
}
const LINES = [FRASER, PITT].map((line) => ({ line, shares: shares(line) }));

/** On the tidal river: which levels it lies between and how much of each ('sea', a gauge, 'Pitt Lake'), or null. */
export function onRiver(lon: number, lat: number): Record<string, number> | null {
  if (lon < -122.93 || lon > -122.2 || lat < 49.1 || lat > 49.36) return null;
  let best = RIVER_KM, out: Record<string, number> | null = null;
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180), ky = 111.32;
  for (const { line, shares: s } of LINES) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
    const ux = (bx - ax) * kx, uy = (by - ay) * ky, px = (lon - ax) * kx, py = (lat - ay) * ky;
    const f = Math.min(1, Math.max(0, (px * ux + py * uy) / (ux * ux + uy * uy))), d = Math.hypot(px - f * ux, py - f * uy);
    if (d >= best) continue;
    best = d;
    out = {};
    for (const [k, v] of Object.entries(s[i - 1]!)) out[k] = (out[k] ?? 0) + v * (1 - f);
    for (const [k, v] of Object.entries(s[i]!)) out[k] = (out[k] ?? 0) + v * f;
  }
  return out;
}

export type Basin = 'Pitt Lake' | 'Sechelt Inlet' | 'Harrison Lake';
export const basinAt = (lon: number, lat: number): Basin | null =>
  inside(PITT_LAKE, lon, lat) ? 'Pitt Lake' : inside(SECHELT, lon, lat) ? 'Sechelt Inlet' : inside(HARRISON, lon, lat) ? 'Harrison Lake' : null;
/** The station inside Sechelt Inlet, which speaks for all of it and for nothing outside. */
export const SECHELT_STATION = 'Porpoise Bay';
/** Whether the map shows any of the tidal rivers or Pitt Lake: then their gauges are read. */
export const showsRivers = ([w, s, e, n]: readonly [number, number, number, number]): boolean => w < -122.2 && e > -122.93 && s < 49.58 && n > 49.1;
