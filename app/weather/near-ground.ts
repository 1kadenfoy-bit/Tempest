// The map's nodes for a model that publishes no pressure levels (HRDPS West),
// worked out from its values near its own ground, in the same shape as every
// other model's (app/data/profile-source.ts): the temperature and wind colours,
// rain or snow, the 0 °C and snow lines and the peaks' labels then read them at
// the real ground's height by the same code (Kaden, Dec 31 2026: "It should use
// elevation data like the other models").
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { fetchGroundBox, type GroundBox } from '../../adapters/openmeteo-maps/ground-cells';
import { MAP_LAT, WORLD_LIMIT, gridRequests, type BBox } from '../../core/geo/grid-request';
import { MemoryStore } from '../../core/store/memory-store';
import { AIR_AT, humidityAt, profilesFromGround } from '../../core/temperature/ground-profile';
import { cellOf, interpolateProfile, newProfile, sampleProfile, type NodeGrid } from '../../core/temperature/toposcale';
import { PROFILE_LEVELS, type VariableName } from '../../core/vocabulary';
import { GROUND_LEVELS, WIND_AT, windLevel } from '../../core/wind/near-ground';
import { fromUV } from '../../core/wind/wind';
import type { Lattice, NodeData } from '../data/profile-source';

const boxes = new MemoryStore<GroundBox>(12);
const coming = new Map<string, Promise<GroundBox>>();
async function groundBox(run: RunMetadata, step: Date, vars: readonly string[], box: BBox, zoom: number, finest: number | undefined, cachedOnly: boolean): Promise<GroundBox | null> {
  // A model of one region: never across the 180° line.
  const req = gridRequests(box, zoom, WORLD_LIMIT, finest)[0];
  if (!req) return null;
  const key = `${run.model}|${run.referenceTime.toISOString()}|${step.toISOString()}|${req.key}|${vars.join()}`;
  const hit = boxes.get(key);
  if (hit || cachedOnly) return hit ?? null;
  let p = coming.get(key);
  if (!p) {
    p = fetchGroundBox(run, step, vars, req).then((b) => { boxes.put(key, b); return b; }).finally(() => coming.delete(key));
    coming.set(key, p);
  }
  return p;
}

/** How far past the nodes the cells are read (degrees of latitude): each node is worked out from the same cells wherever the map is. */
const PAD = 0.4;
/** Below this zoom only the 10 m wind is read: the nodes are then too far apart for the ground's height to matter. */
const HIGHER_WINDS_FROM = 6.5;
/** At most this many nodes for the wind, which changes from cell to cell. */
const MOST_NODES = 4000;

const lonAt = (b: GroundBox, i: number) => b.bbox[0] + ((i + 0.5) / b.nx) * (b.bbox[2] - b.bbox[0]);
const latAt = (b: GroundBox, j: number) => b.bbox[1] + ((j + 0.5) / b.ny) * (b.bbox[3] - b.bbox[1]);

/** Temperature and humidity by height at the lattice; null when the values did not come (or are not in memory). */
async function airNodes(run: RunMetadata, step: Date, { lons, lats }: Lattice, zoom: number, cachedOnly: boolean): Promise<NodeData | null> {
  const south = lats[0]!, north = lats[lats.length - 1]!, wide = PAD / Math.max(0.1, Math.cos((south * Math.PI) / 180));
  const b = await groundBox(run, step, [`temperature_${AIR_AT}m`, 'temperature_2m', 'relative_humidity_2m'], [lons[0]! - wide, Math.max(-MAP_LAT, south - PAD), lons[lons.length - 1]! + wide, Math.min(MAP_LAT, north + PAD)], zoom, undefined, cachedOnly);
  const temp = b?.values[`temperature_${AIR_AT}m`], low = b?.values.temperature_2m, lowRh = b?.values.relative_humidity_2m;
  if (!b || !temp) return null;
  const n = b.nx * b.ny, rh = low && lowRh ? lowRh.map((h, k) => humidityAt(h, low[k]!, temp[k]!)) : null;
  const fit = profilesFromGround({ lon: Float64Array.from({ length: n }, (_, k) => lonAt(b, k % b.nx)), lat: Float64Array.from({ length: n }, (_, k) => latAt(b, Math.floor(k / b.nx))), height: b.ground.map((z) => z + AIR_AT), temp, rh }, lons, lats);
  if (!fit) return null;
  const at = (a: Float32Array, k: number) => a.subarray(k * fit.nl, (k + 1) * fit.nl) as Float32Array;
  const count = lons.length * lats.length;
  return {
    lons, lats,
    profiles: Array.from({ length: count }, (_, k) => ({ gh: at(fit.gh, k), temp: at(fit.temp, k) })),
    values: Array.from({ length: count }, (_, k) => {
      const hum = fit.rh;
      return hum ? Object.fromEntries(PROFILE_LEVELS.map((l, i) => [`relative_humidity_${l}hPa`, hum[k * fit.nl + i]!])) : {};
    }),
  };
}

/** The wind at the model's own cells over the view, at levels above each one's ground; with `air`, the temperature there too (the feels-like). */
async function windNodes(run: RunMetadata, step: Date, view: Lattice, zoom: number, air: NodeGrid | null, gridKm: number, cachedOnly: boolean): Promise<NodeData | null> {
  const box: BBox = [view.lons[0]!, view.lats[0]!, view.lons[view.lons.length - 1]!, view.lats[view.lats.length - 1]!];
  const winds = zoom >= HIGHER_WINDS_FROM ? WIND_AT : WIND_AT.slice(0, 1);
  const vars = ['wind_gusts_10m', ...winds.flatMap((h) => [`wind_speed_${h}m`, `wind_direction_${h}m`]), ...(air ? ['temperature_2m', 'relative_humidity_2m'] : [])];
  const b = await groundBox(run, step, vars, box, zoom, gridKm / 111.3, cachedOnly);
  if (!b) return null;
  // Every cell over the view and one past each side; every second, fourth and so on of the grid where they are too many, the same ones wherever the map is.
  const inside = (n: number, every: number, at: (i: number) => number, lo: number, hi: number) =>
    Array.from({ length: Math.ceil(n / every) }, (_, k) => k * every).filter((i) => at(i + every) >= lo && at(i - every) <= hi);
  let is: number[], js: number[], every = 1;
  do {
    is = inside(b.nx, every, (i) => lonAt(b, i), box[0], box[2]);
    js = inside(b.ny, every, (j) => latAt(b, j), box[1], box[3]);
    every *= 2;
  } while (is.length * js.length > MOST_NODES);
  if (is.length < 2 || js.length < 2) return null;
  const mid = air && newProfile(air.profiles[0]!.gh.length);
  const out: NodeData = { lons: is.map((i) => lonAt(b, i)), lats: js.map((j) => latAt(b, j)), profiles: [], values: [] };
  for (const j of js) {
    const [iLat, wLat] = air ? cellOf(air.lats, latAt(b, j)) : [0, 0];
    for (const i of is) {
      const c = j * b.nx + i, ground = b.ground[c]!;
      const gh = Float32Array.from(GROUND_LEVELS, (h) => ground + h);
      if (mid) { const [iLon, wLon] = cellOf(air.lons, lonAt(b, i)); interpolateProfile(air, iLat, wLat, iLon, wLon, mid); }
      const at = winds.map((h) => fromUV(b.values[`u_${h}m`]![c]!, b.values[`v_${h}m`]![c]!));
      const v: Record<string, number> = { wind_speed_10m: at[0]!.speed, wind_direction_10m: at[0]!.dir, wind_gusts_10m: b.values.wind_gusts_10m?.[c] ?? at[0]!.speed };
      PROFILE_LEVELS.forEach((l, k) => {
        const w = at[Math.min(at.length - 1, windLevel(GROUND_LEVELS[k]!))]!;
        v[`wind_speed_${l}hPa`] = w.speed;
        v[`wind_direction_${l}hPa`] = w.dir;
      });
      if (air) { v.temperature_2m = b.values.temperature_2m![c]!; v.relative_humidity_2m = b.values.relative_humidity_2m?.[c] ?? NaN; }
      out.profiles.push({ gh, temp: mid ? gh.map((z) => sampleProfile(mid.gh, mid.temp, z)) : new Float32Array(gh.length) });
      out.values.push(v);
    }
  }
  return filled(out);
}

/** Cells past the model's edge take the nearest one's values in their row (the mask keeps them off the map); null with none. */
function filled(d: NodeData): NodeData | null {
  const nx = d.lons.length, ok = d.profiles.map((p, n) => Number.isFinite(p.gh[0]! + d.values[n]!.wind_speed_10m!));
  const known = ok.flatMap((x, n) => (x ? [n] : []));
  if (!known.length) return null;
  if (known.length === ok.length) return d;
  const away = (a: number, b: number) => Math.hypot((a % nx) - (b % nx), Math.floor(a / nx) - Math.floor(b / nx));
  // Every eighth is near enough for what is never drawn.
  const few = known.filter((_, i) => i % 8 === 0);
  const from = ok.map((x, n) => (x ? n : few.reduce((a, b) => (away(b, n) < away(a, n) ? b : a))));
  return { ...d, profiles: from.map((n) => d.profiles[n]!), values: from.map((n) => d.values[n]!) };
}

/**
 * What nodeGrid gives for the other models (`extra`: the layer's variables).
 * The nodes are the lattice's own; with wind they are the model's cells over it.
 */
export async function nearGroundGrid(run: RunMetadata, step: Date, lattice: Lattice, zoom: number, gridKm: number, extra: readonly VariableName[], cachedOnly: boolean): Promise<NodeData | null> {
  const wind = extra.includes('wind_speed_10m'), air = extra.some((v) => v.startsWith('temperature_'));
  const nodes = air ? await airNodes(run, step, lattice, zoom, cachedOnly) : null;
  if (air && !nodes) return null;
  return wind ? windNodes(run, step, lattice, zoom, nodes, gridKm, cachedOnly) : nodes;
}
