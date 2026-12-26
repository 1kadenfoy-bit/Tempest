// Works out the landscapes off the main thread: reads the land cover of a piece
// of the map, places its plants (core/landscape/plants.ts), and paints its
// ground. app/map/landscape.ts asks.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { landCoverAt } from '../../adapters/nrcan-landcover/landcover';
import { latOf, lonOf } from '../../core/geo/mercator';
import { COVER, cropAt, MIX_M, patch, plantsIn, wander } from '../../core/landscape/plants';
import { COAST, DRY, MOUNTAINS, PRAIRIE, readRegions, regionShares, REGIONS, type RegionGrid, type Season, treelineAt } from '../../core/landscape/regions';
import type { TreeTile } from '../../core/trees/trees';

interface Place { z: number; x: number; y: number; regions: string; heights: Float32Array | null; heightsSide: number; treeline: number }
export type LandscapeAsk = Place & (
  /** `map`: the base map's own piece, for the roads, houses and water to keep clear. */
  | { what: 'plants'; small: boolean; season: Season; most: number; larches: boolean; map: ArrayBuffer | null }
  /** Colours as groundPalette and woodsPalette (app/map/landscape-colours.ts) list them. */
  | { what: 'ground'; palette: Uint8Array; treetops: Uint8Array; slots: number; cropSlot: number; side: number });
/** `woods`: the forest alone, as its treetops look from far off, to lie over the snow. `gaps`: some land in the piece has no land cover (another country). */
export interface LandscapeAnswer { id: number; plants?: TreeTile; ground?: Uint8ClampedArray; woods?: Uint8ClampedArray; gaps?: boolean; error?: string }

const EARTH_M = 40_075_016.686;
let regions: Promise<RegionGrid> | null = null;
const regionsFrom = (url: string) => {
  regions ??= fetch(url).then((r) => { if (!r.ok) throw new Error(`landscapes ${r.status}`); return r.arrayBuffer(); }).then(readRegions);
  regions.catch(() => { regions = null; });
  return regions;
};

/** The land cover on a square grid over a piece, rows from the north, with `rim` more cells on every side. */
function coverOn(p: Place, inner: number, rim = 0): Promise<Uint8Array> {
  const n = 2 ** p.z, side = inner + 2 * rim, places = new Float64Array(side * side * 2);
  for (let j = 0; j < side; j++) {
    const lat = latOf((p.y + (j - rim + 0.5) / inner) / n);
    for (let i = 0; i < side; i++) { places[(j * side + i) * 2] = lonOf((p.x + (i - rim + 0.5) / inner) / n); places[(j * side + i) * 2 + 1] = lat; }
  }
  return landCoverAt(places, (EARTH_M * Math.cos((latOf((p.y + 0.5) / n) * Math.PI) / 180)) / n / inner);
}

const cornersOf = (p: Place, g: RegionGrid) => [0, 1, 2, 3].map((k) => {
  const n = 2 ** p.z, shares = new Float32Array(REGIONS);
  regionShares(g, lonOf((p.x + (k & 1)) / n), latOf((p.y + (k >> 1)) / n), shares);
  return shares;
});

/** A piece out here covers many landscapes: their shares, and the treeline, are looked up at this many places across it. */
const WIDE_ZOOM = 9, WIDE_PARTS = 16;
/** Each landscape's share, and the treeline (m), at even places over a piece: `parts` + 1 each way, rows from the north. */
function sharesOn(p: Place, g: RegionGrid): { parts: number; shares: Float32Array[]; treelines: Float32Array } {
  const parts = p.z < WIDE_ZOOM ? WIDE_PARTS : 1, side = parts + 1, n = 2 ** p.z, treelines = new Float32Array(side * side);
  const shares = Array.from({ length: side * side }, (_, k) => {
    const lon = lonOf((p.x + (k % side) / parts) / n), lat = latOf((p.y + Math.floor(k / side) / parts) / n), out = new Float32Array(REGIONS);
    regionShares(g, lon, lat, out);
    treelines[k] = parts === 1 ? p.treeline : treelineAt(lat, lon);
    return out;
  });
  return { parts, shares, treelines };
}

const BLOCKED_SIDE = 256;
/** How wide a strip is kept clear of trees along each kind of line (m). */
const CLEAR_M: Record<string, number> = { highway: 34, major_road: 22, minor_road: 14, rail: 14, path: 5, other: 9 };
const STREAM_M = 7, HOUSE_M = 5;

/** Where the base map has a road, a house or water: nothing may stand there. */
function blockedOn(map: ArrayBuffer, metres: number, small: boolean): Uint8Array | null {
  if (typeof OffscreenCanvas === 'undefined' || !map.byteLength) return null;
  const g = new OffscreenCanvas(BLOCKED_SIDE, BLOCKED_SIDE).getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const { layers } = new VectorTile(new PbfReader(new Uint8Array(map)));
  g.lineJoin = g.lineCap = 'round';
  for (const name of ['water', 'buildings', 'roads'] as const) {
    const layer = layers[name];
    if (!layer) continue;
    const k = BLOCKED_SIDE / layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type === 1 || f.properties.is_tunnel) continue;
      // The ferry's way is no road.
      if (name === 'roads' && f.properties.kind_detail === 'ferry') continue;
      g.beginPath();
      for (const ring of f.loadGeometry()) ring.forEach((p, j) => g[j ? 'lineTo' : 'moveTo'](p.x * k, p.y * k));
      if (f.type === 3) g.fill('evenodd');
      const wide = name === 'roads' ? CLEAR_M[String(f.properties.kind)] ?? 9 : name === 'buildings' ? HOUSE_M : f.type === 2 ? STREAM_M : 0;
      // Grass grows closer to a road than a tree stands.
      if (wide) { g.lineWidth = Math.max(1, ((small ? 0.6 : 1) * wide * BLOCKED_SIDE) / metres); g.stroke(); }
    }
  }
  const { data } = g.getImageData(0, 0, BLOCKED_SIDE, BLOCKED_SIDE), out = new Uint8Array(BLOCKED_SIDE * BLOCKED_SIDE);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3]!;
  return out;
}

const COVER_SIDE = 64;

async function plants(a: LandscapeAsk & { what: 'plants' }): Promise<TreeTile> {
  // The far pieces are four times as wide: read as finely as the ground they cover is.
  const side = a.z <= 12 ? COVER_SIDE * 3 : COVER_SIDE;
  const [g, cover] = await Promise.all([regionsFrom(a.regions), coverOn(a, side)]);
  const n = 2 ** a.z, west = lonOf(a.x / n), north = latOf(a.y / n), metres = (EARTH_M * Math.cos((north * Math.PI) / 180)) / n;
  return plantsIn({
    x: a.x, y: a.y, metres, small: a.small, season: a.season, most: a.most,
    cover, coverSide: side, heights: a.heights ?? new Float32Array(1), heightsSide: a.heights ? a.heightsSide : 1,
    treeline: a.treeline, larches: a.larches, corners: cornersOf(a, g),
    lonLat: [west, north, 360 / n, north - latOf((a.y + 1) / n)],
    blocked: a.map ? blockedOn(a.map, metres, a.small) : null, blockedSide: BLOCKED_SIDE,
  });
}

/** Above this the dry interior is mountains (core/landscape/plants.ts). */
const DRY_BELOW_M = 1000;

/** Patches across the whole map: some 170 m each here. */
const PATCHES = 150_000;
/** How far around a place its houses and streets are counted (m): one farmyard is grass, the middle of a city is not. */
const TOWN_M = 220;
/** At most this much of a town's ground is paved: lawns and yards show everywhere. */
const PAVED = 0.75;
/** How built up each cell is, 0 to 1: the share of town within `rim` cells of it. */
function builtUp(cover: Uint8Array, side: number, rim: number): Float32Array | null {
  if (!cover.includes(COVER.town)) return null;
  const wide = side + 2 * rim, sums = new Uint32Array((wide + 1) ** 2), out = new Float32Array(side * side), span = 2 * rim + 1;
  for (let j = 0; j < wide; j++) for (let i = 0, row = 0; i < wide; i++) {
    row += cover[j * wide + i] === COVER.town ? 1 : 0;
    sums[(j + 1) * (wide + 1) + i + 1] = sums[j * (wide + 1) + i + 1]! + row;
  }
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const a = j * (wide + 1) + i, b = (j + span) * (wide + 1) + i;
    out[j * side + i] = (sums[b + span]! - sums[b]! - sums[a + span]! + sums[a]!) / span ** 2;
  }
  return out;
}

/** How much of the ground treetops hide, seen from far off. The rest shows what lies under them: snow, or their own ground. */
const TREETOPS: Partial<Record<number, number>> = { [COVER.needle]: 0.78, [COVER.taiga]: 0.55, [COVER.mixed]: 0.62, [COVER.leaf]: 0.42 };
/** Past this many metres a pixel the ground's patches are finer than the picture. */
const PATCHY_M = 150;

/** No lake lies on ground steeper than this: there the land cover took a cliff's shadow for water. */
const LAKE_SLOPE = 0.15;
function steepAt(a: Place, u: number, v: number, metres: number): boolean {
  const { heights: h, heightsSide: n } = a;
  if (!h) return false;
  const i = Math.min(n - 2, Math.max(1, Math.floor(u * n))), j = Math.min(n - 2, Math.max(1, Math.floor(v * n))), k = j * n + i;
  return Math.hypot(h[k + 1]! - h[k - 1]!, h[k + n]! - h[k - n]!) > (LAKE_SLOPE * 2 * metres) / n;
}

/** Whether a place without land cover is land: the open sea has none, and the map's own water lies over it. */
const landAt = (a: Place, u: number, v: number): boolean =>
  !a.heights || a.heights[Math.floor(v * a.heightsSide) * a.heightsSide + Math.floor(u * a.heightsSide)]! > SEA_M;
const SEA_M = 1;

async function ground(a: LandscapeAsk & { what: 'ground' }): Promise<{ ground: Uint8ClampedArray; woods: Uint8ClampedArray; gaps: boolean }> {
  const { side, palette, treetops } = a, n = 2 ** a.z, metres = (EARTH_M * Math.cos((latOf((a.y + 0.5) / n) * Math.PI) / 180)) / n / side;
  const rim = Math.max(1, Math.round(TOWN_M / metres)), wide = side + 2 * rim;
  const [g, cover] = await Promise.all([regionsFrom(a.regions), coverOn(a, side, rim)]);
  const { parts, shares, treelines } = sharesOn(a, g), town = builtUp(cover, side, rim), out = new Uint8ClampedArray(side * side * 4), woods = new Uint8ClampedArray(side * side * 4), share = new Float32Array(REGIONS);
  let gaps = false;
  for (let j = 0; j < side; j++) {
    const v = (j + 0.5) / side, lat = latOf((a.y + v) / n), down = Math.floor(v * parts), fv = v * parts - down;
    for (let i = 0; i < side; i++) {
      const k = j * side + i, seen = cover[(j + rim) * wide + i + rim]!;
      if (!seen) { gaps ||= landAt(a, (i + 0.5) / side, (j + 0.5) / side); continue; }
      const c = seen === COVER.water && steepAt(a, i / side, j / side, metres * side) ? COVER.bare : seen;
      const u = (i + 0.5) / side, height = a.heights ? a.heights[Math.floor(v * a.heightsSide) * a.heightsSide + Math.floor(u * a.heightsSide)]! : 0;
      const along = Math.floor(u * parts), fu = u * parts - along, q = down * (parts + 1) + along, treeline = treelines[q]!;
      const [nw, ne, sw, se] = [shares[q]!, shares[q + 1]!, shares[q + parts + 1]!, shares[q + parts + 2]!];
      for (let r = 1; r < REGIONS; r++) share[r] = (nw[r]! * (1 - fu) + ne[r]! * fu) * (1 - fv) + (sw[r]! * (1 - fu) + se[r]! * fu) * fv;
      // As the plants do, the ground changes gradually with height, its borders wandering.
      const here = height + wander(lonOf((a.x + u) / n), lat), up = share[DRY]! * Math.min(1, Math.max(0, (here - DRY_BELOW_M) / (2 * MIX_M) + 0.5));
      share[MOUNTAINS]! += up; share[DRY]! -= up;
      const tops = TREETOPS[c];
      let red = 0, green = 0, blue = 0, sum = 0, bare = 0, topRed = 0, topGreen = 0, topBlue = 0;
      for (let r = 1; r < REGIONS; r++) {
        const s = share[r]!;
        if (s <= 0) continue;
        const at = (r * a.slots + (c === COVER.crops && r === PRAIRIE ? a.cropSlot + cropAt(lonOf((a.x + u) / n), lat) : c)) * 3;
        // Near the treeline the meadows show between the trees.
        const open = c === COVER.needle && (r === MOUNTAINS || r === COAST) ? 0.5 * Math.min(1, Math.max(0, (here - treeline + 500) / 500)) : c === COVER.town ? 1 - PAVED * Math.min(1, town![k]! * 1.2) : 0, also = (r * a.slots + COVER.grass) * 3;
        const mixed = (q: number) => palette[at + q]! * (1 - open) + palette[also + q]! * open;
        red += s * mixed(0); green += s * mixed(1); blue += s * mixed(2); sum += s; bare += s * open;
        if (tops) { topRed += s * treetops[at]!; topGreen += s * treetops[at + 1]!; topBlue += s * treetops[at + 2]!; }
      }
      if (sum <= 0) { gaps = true; continue; }
      // No ground is one flat colour: lighter and darker patches, the same wherever the pieces are cut.
      const x = ((a.x + u) / n) * PATCHES, y = ((a.y + v) / n) * PATCHES, tone = c === COVER.water || c === COVER.ice || metres > PATCHY_M ? 1 / sum : (0.88 + 0.16 * patch(x, y) + 0.08 * patch(x * 3.1, y * 3.1)) / sum;
      out[k * 4] = red * tone; out[k * 4 + 1] = green * tone; out[k * 4 + 2] = blue * tone; out[k * 4 + 3] = 255;
      if (tops) { woods[k * 4] = topRed * tone; woods[k * 4 + 1] = topGreen * tone; woods[k * 4 + 2] = topBlue * tone; woods[k * 4 + 3] = 255 * tops * (1 - bare / sum); }
    }
  }
  return { ground: out, woods, gaps };
}

self.onmessage = async (e: MessageEvent<LandscapeAsk & { id: number }>) => {
  const { id } = e.data, reply = (a: Omit<LandscapeAnswer, 'id'>, give: Transferable[] = []) => (self as unknown as Worker).postMessage({ id, ...a }, give);
  try {
    if (e.data.what === 'plants') { const p = await plants(e.data); reply({ plants: p }, [p.data.buffer]); }
    else { const p = await ground(e.data); reply(p, [p.ground.buffer, p.woods.buffer]); }
  } catch (err) { reply({ error: String(err) }); }
};
