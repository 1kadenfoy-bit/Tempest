// What stands on the ground, plant by plant: from what covers it (the land
// cover maps of Canada and the US, 30 m), the landscape around it (core/landscape/regions.ts),
// the height and the treeline. The map says forest, grass or tundra; which
// trees, how many and how tall are typical figures for that landscape, and each
// one's exact place is ours. Where a survey measured the trees one by one
// (public/trees) those stand instead.
//
// The result has the shape of the surveyed trees' files (core/trees/trees.ts):
// three bytes to a plant, in squares, a run for each kind.
import { SQUARES, TREE_BYTES, type TreeSquare, type TreeTile } from '../trees/trees';
import { ARCTIC, CHAPARRAL, COAST, DESERT, DRY, HAWAII, LEAFY, MOUNTAINS, NORTH, PRAIRIE, REGIONS, SOUTH, type Season } from './regions';

/** The land cover's classes (its ClassIndex_v2.pdf). */
export const COVER = { needle: 1, taiga: 2, leaf: 5, mixed: 6, shrub: 8, grass: 10, shrubTundra: 11, grassTundra: 12, bareTundra: 13, wetland: 14, crops: 15, bare: 16, town: 17, water: 18, ice: 19 } as const;

/** Every kind of plant. The first is what the surveyed trees are drawn as. */
export const KINDS = ['fir', 'cedar', 'spruce', 'pine', 'larch', 'leafy', 'birch', 'windswept', 'cactus', 'palm', 'shrub', 'sage', 'grass', 'flower', 'fern', 'rock', 'bale', 'wheat', 'canola', 'cotton', 'corn'] as const;
export type Kind = (typeof KINDS)[number];
/** From here on: too small to see from far off, and stored in steps of 5 cm instead of 25. */
export const FIRST_SMALL = KINDS.indexOf('shrub');
export const isSmall = (kind: number) => kind >= FIRST_SMALL;
export const stepOf = (kind: number) => (isSmall(kind) ? 0.05 : 0.25);

/** Of a kind: how many to a hectare, and the shortest and tallest (m). */
type Some = readonly [Kind, number, number, number];

/** How a place lies: low, in the middle, near the treeline, above it. */
export const LOW = 0, MIDDLE = 1, HIGH = 2, TOP = 3;
/** Below this the dry interior is grass and pine, above it fir (m): 1,000 in BC, and higher the further south (2,400 in Arizona). */
export const dryBelow = (lat: number): number => 1000 + Math.max(0, 49 - lat) * 100;
/** The last trees, smaller and further apart, begin this far below the treeline (m). */
const HIGH_BELOW_M = 300;
export const bandAt = (height: number, treeline: number, dry = 1000): number => (height > treeline ? TOP : height > treeline - HIGH_BELOW_M ? HIGH : height > dry ? MIDDLE : LOW);

const hilly = (region: number) => region === COAST || region === DRY || region === MOUNTAINS || region === DESERT || region === CHAPARRAL || region === HAWAII;

/** Plants that stand only in a part of their landscape. */
export interface Local {
  /** Subalpine larches. */
  larches?: boolean;
  /** Saguaros, in the Sonoran desert alone. */
  saguaros?: boolean;
  /** Palms, in Florida and along the Gulf. */
  palms?: boolean;
}
export const localAt = (lat: number, lon: number): Local => ({
  larches: lat < 51.8 && lat > 45.5 && lon > -121 && lon < -113.5,
  saguaros: lat < 34.6 && lon > -114.8 && lon < -110,
  palms: lon > -98 && lat < 30.6,
});

/** The trees of a landscape on ground of a class. */
export function treesOf(region: number, cover: number, band: number, { larches, saguaros, palms }: Local = {}): readonly Some[] {
  const high = hilly(region) && band >= HIGH;
  const needles = (k: number): Some[] => {
    if (high) return [...(region === COAST ? [['fir', 230 * k, 6, 18]] : larches ? [['fir', 160 * k, 6, 16], ['larch', 110 * k, 7, 15]] : [['fir', 230 * k, 6, 16]]) as Some[], ['windswept', 40 * k, 2, 5]];
    switch (region) {
      case COAST: return [['cedar', 55 * k, 32, 55], ['fir', 165 * k, 16, 38]];
      case DRY: return band === LOW ? [['pine', 48 * k, 14, 30], ['fir', 14 * k, 10, 22]] : [['fir', 190 * k, 12, 28], ['pine', 14 * k, 18, 30]];
      case MOUNTAINS: return [['fir', 150 * k, 12, 30], ['spruce', 70 * k, 12, 26]];
      case LEAFY: return [['fir', 170 * k, 10, 22], ['birch', 20 * k, 10, 16]];
      case ARCTIC: return [['spruce', 60 * k, 2, 6]];
      case SOUTH: return [['pine', 150 * k, 16, 30], ['leafy', 14 * k, 8, 16], ...(palms ? [['palm', 10 * k, 5, 11] as Some] : [])];
      // Juniper and pinyon low down, tall pines above.
      case DESERT: return band === LOW ? [['pine', 85 * k, 3, 8]] : [['pine', 80 * k, 12, 28], ['fir', 20 * k, 10, 24]];
      case CHAPARRAL: return [['pine', 80 * k, 12, 30], ['fir', 60 * k, 14, 36]];
      case HAWAII: return [['pine', 110 * k, 12, 24]];
      default: return [['spruce', 230 * k, 5, 15], ['larch', 14 * k, 6, 12]];
    }
  };
  const leaves = (k: number): Some[] => (region === LEAFY ? [['leafy', 105 * k, 13, 23], ['birch', 45 * k, 11, 18]] : region === COAST ? [['leafy', 110 * k, 10, 20]] : region === SOUTH ? (palms ? [['leafy', 62 * k, 12, 24], ['pine', 45 * k, 14, 26], ['palm', 28 * k, 5, 12]] : [['leafy', 135 * k, 13, 26]]) : region === DESERT ? [['leafy', 45 * k, 5, 11]] : region === CHAPARRAL ? [['leafy', 60 * k, 7, 14]] : region === HAWAII ? [['leafy', 135 * k, 9, 21], ...(band === LOW ? [['palm', 18 * k, 8, 16] as Some] : [])] : [['birch', 190 * k, 8, 17]]);
  switch (cover) {
    case COVER.needle: return needles(1);
    // The open forest of the far north: thin, short, far apart.
    case COVER.taiga: return region === ARCTIC ? needles(0.8) : [['spruce', 120, 3, 9], ['larch', 8, 4, 9]];
    case COVER.leaf: return leaves(1);
    case COVER.mixed: return [...needles(0.5), ...leaves(0.5)];
    case COVER.shrub: return band === TOP && hilly(region) ? [['windswept', 14, 1.5, 3.5]] : high ? [['windswept', 22, 2, 5], ['fir', 12, 4, 9]] : region === DRY ? [['pine', 5, 10, 22]] : region === LEAFY ? [['leafy', 10, 6, 12]] : region === PRAIRIE ? [['birch', 14, 5, 10]] : region === ARCTIC ? [] : region === DESERT ? (band === LOW ? (saguaros ? [['cactus', 9, 3, 11], ['leafy', 3, 3, 6]] : []) : [['pine', 10, 3, 7]]) : region === CHAPARRAL ? [['leafy', 7, 4, 9]] : region === SOUTH ? [['pine', 12, 4, 14], ...(palms ? [['palm', 6, 4, 9] as Some] : [])] : region === HAWAII ? [['leafy', 16, 3, 8]] : [['fir', 14, 4, 12]];
    case COVER.grass: return region === DRY && band === LOW ? [['pine', 1.6, 14, 26]] : region === MOUNTAINS && band === HIGH ? [['windswept', 6, 2, 4]] : region === CHAPARRAL && !high ? [['leafy', 5, 7, 14]] : region === HAWAII && band === LOW ? [['palm', 2, 7, 14]] : [];
    case COVER.wetland: return region === SOUTH ? [['leafy', 26, 8, 18], ...(palms ? [['palm', 5, 5, 10] as Some] : [])] : region === ARCTIC || region === PRAIRIE || region > ARCTIC ? [] : region === COAST ? [['fir', 14, 4, 12]] : [['spruce', 42, 2, 8], ['larch', 14, 4, 10]];
    default: return [];
  }
}

/** A farm's fields: which crop, by the quarter sections the prairie is surveyed in (about 800 m). Where corn grows, it stands in for canola, and for some of the wheat. */
export const WHEAT = 0, CANOLA = 1, HAY = 2, CORN = 3;
/** The US corn country: south of Lake Erie, and west of Lake Huron. */
const cornAt = (lon: number, lat: number): boolean => lon > -100.5 && (lat < 41.7 || (lat < 46.5 && lon < -83.2));
export function cropAt(lon: number, lat: number): number {
  const a = Math.floor(lon / 0.01174), b = Math.floor(lat / 0.00723);
  const crop = Math.floor(hash(a, b, 7) * 3);
  return cornAt(lon, lat) && (crop === CANOLA || (crop === WHEAT && lon > -97)) ? CORN : lat < 47 && lon < -83.2 && crop === CANOLA ? HAY : crop;
}
export function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise, 0 to 1. */
export function patch(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
  return (hash(i, j, 3) * (1 - u) + hash(i + 1, j, 3) * u) * (1 - v) + (hash(i, j + 1, 3) * (1 - u) + hash(i + 1, j + 1, 3) * u) * v;
}
/**
 * One forest gives way to the next over a few hundred metres of height, never along a contour (Kaden, Dec 24 2026):
 * the border wanders up and down by this much from slope to slope, and the trees of both sides mix this far across it (m).
 */
export const WANDER_M = 150, MIX_M = 170;
/** How much higher or lower than usual the borders lie at a place (m). */
export const wander = (lon: number, lat: number) => (patch(lon / 0.009, lat / 0.006) + patch(lon / 0.0035, lat / 0.0023) - 1) * WANDER_M;

/** What is small: bushes, grass, flowers, ferns, rocks, bales. Seen only from close by. */
export function smallOf(region: number, cover: number, band: number, season: Season, crop: number): readonly Some[] {
  const summer = season === 'summer', winter = season === 'winter', spring = season === 'spring', grass = winter ? 0.35 : 1;
  const inSpring = (many: number, low = 0.4, high = 0.7): Some[] => (spring ? [['flower', many, low, high]] : []);
  const alpine = hilly(region) && band >= HIGH;
  // Up here spring is still under the snow: the flowers come with summer.
  const meadow: Some[] = [['grass', 630 * (spring ? 0.35 : grass), 0.5, 1.03], ['rock', 26, 0.6, 2.2], ...(summer ? [['flower', 300, 0.5, 0.8] as Some] : [])];
  const tundra = (shrubs: number, tufts: number, rocks: number): Some[] => [['shrub', shrubs, 0.4, 1], ['grass', tufts * 1.6 * grass, 0.4, 0.9], ['rock', rocks, 0.6, 2.6], ...(summer ? [['cotton', tufts * 0.35, 0.5, 0.8] as Some] : []), ...inSpring(tufts * 0.45, 0.3, 0.5)];
  switch (cover) {
    case COVER.needle: case COVER.taiga: case COVER.mixed: case COVER.leaf:
      if (region === COAST && !alpine) return [['fern', 330, 0.8, 1.6], ['shrub', 40, 0.8, 1.8], ['rock', 5, 0.8, 1.8]];
      if (region === DRY && band === LOW) return [['grass', 720 * grass, 0.6, 1.26], ['sage', 36, 0.6, 1.3], ['rock', 5, 0.6, 1.8], ...inSpring(90)];
      if (region === SOUTH) return [['shrub', 150, 0.6, 1.5], ['fern', 80, 0.6, 1.2], ['grass', 260 * grass, 0.5, 1.03]];
      if (region === HAWAII) return [['fern', 360, 0.8, 1.8], ['shrub', 90, 0.8, 2]];
      if (region === DESERT) return [['sage', 70, 0.5, 1.3], ['grass', 260 * grass, 0.4, 0.9], ['rock', 14, 0.6, 2.2]];
      if (region === CHAPARRAL) return [['grass', 520 * grass, 0.6, 1.2], ['shrub', 60, 0.8, 2], ['rock', 6, 0.6, 2], ...inSpring(140)];
      if (region === NORTH) return [['shrub', 170, 0.5, 1.1], ['grass', 240 * grass, 0.5, 1.03]];
      return [['grass', 225 * grass, 0.5, 1.03], ['shrub', 50, 0.6, 1.4], ['rock', 9, 0.6, 2], ...(region === LEAFY && cover !== COVER.needle ? inSpring(260) : [])];
    case COVER.shrub:
      if (alpine) return [...meadow, ['shrub', 60, 0.5, 1.2]];
      if (region === DESERT) return [['sage', 105, 0.5, 1.5], ['grass', 110 * grass, 0.3, 0.7], ['rock', 16, 0.5, 2.2], ...inSpring(190)];
      if (region === CHAPARRAL) return [['shrub', 400, 0.9, 2.6], ['sage', 90, 0.6, 1.4], ['grass', 160 * grass, 0.5, 1], ['rock', 8, 0.6, 2.2], ...inSpring(90)];
      return region === DRY ? [['sage', 210, 0.6, 1.4], ['grass', 690 * grass, 0.6, 1.26], ['rock', 8, 0.6, 2], ...(summer ? [['flower', 40, 0.5, 0.7] as Some] : []), ...inSpring(170)] : [['shrub', 260, 0.8, 2.2], ['grass', 330 * grass, 0.6, 1.15]];
    case COVER.grass:
      if (alpine) return meadow;
      if (region === DESERT) return [['grass', 480 * grass, 0.4, 0.9], ['sage', 40, 0.5, 1.2], ['rock', 9, 0.6, 1.8], ...inSpring(160)];
      if (region === CHAPARRAL) return [['grass', 1080 * grass, 0.6, 1.3], ['rock', 4, 0.6, 1.8], ...inSpring(300)];
      return region === DRY ? [['grass', 960 * grass, 0.6, 1.26], ['sage', 60, 0.6, 1.3], ['rock', 5, 0.6, 1.8], ...inSpring(240)] : [['grass', 1050 * grass, 0.7, 1.49], ['shrub', 10, 0.6, 1.2], ...(summer ? [['flower', 60, 0.5, 0.8] as Some] : []), ...inSpring(130)];
    case COVER.wetland: return [['grass', 720 * grass, 0.7, 1.38], ['shrub', 90, 0.5, 1.2], ...(summer && (region === NORTH || region === ARCTIC) ? [['cotton', 140, 0.5, 0.8] as Some] : [])];
    case COVER.shrubTundra: return tundra(330, 200, 14);
    case COVER.grassTundra: return tundra(110, 420, 22);
    case COVER.bareTundra: return tundra(90, 260, 45);
    case COVER.bare: return [['rock', 70, 0.6, 2.6], ...(alpine && !winter ? [['grass', 45, 0.4, 0.8] as Some] : [])];
    case COVER.crops:
      if (crop === CORN) return summer ? [['corn', 1250, 1.8, 2.7]] : [['wheat', spring ? 0 : 420 * grass, 0.2, 0.4], ['grass', spring ? 600 : 60, 0.15, 0.3]];
      // The hay stands uncut; wheat has just come up, canola is only now being sown.
      if (spring) return crop === HAY || region !== PRAIRIE ? [['grass', 800, 0.4, 0.8]] : [['grass', crop === WHEAT ? 700 : 90, 0.15, 0.3]];
      if (crop === HAY || region !== PRAIRIE) return winter || crop !== HAY ? [['grass', 390 * grass, 0.4, 0.92]] : [['grass', 630, 0.4, 1.03], ['bale', 3.5, 1.9, 2.4]];
      return summer ? [[crop === CANOLA ? 'canola' : 'wheat', 1500, 0.8, 1.1]] : [['bale', winter ? 0.8 : 4, 1.9, 2.4], ['wheat', 160 * grass, 0.2, 0.35]];
    default: return [];
  }
}

export interface PlantsAsk {
  x: number; y: number;
  /** The tile's width on the ground (m). */
  metres: number;
  small: boolean;
  season: Season;
  /** The most plants to a square: distant tiles are told whole by a part of their trees. */
  most: number;
  /** The part of all its places that is looked at at all (0 to 1): the furthest tiles never show more. */
  part?: number;
  /** Classes on a square grid over the tile, `coverSide` to a side, rows from the north. */
  cover: Uint8Array; coverSide: number;
  /** Ground heights (m) on another. */
  heights: Float32Array; heightsSide: number;
  treeline: number;
  /** What grows in this part of its landscape alone. */
  local: Local;
  /** How much of each landscape its north-west, north-east, south-west and south-east corner has. */
  corners: readonly Float32Array[];
  /** West and north edge, and size, in degrees: for the fields. */
  lonLat: readonly [west: number, north: number, width: number, height: number];
  /** 255 where nothing may stand (roads, buildings, water), on a grid `blockedSide` to a side; or none. */
  blocked: Uint8Array | null; blockedSide: number;
}

/** A small seeded random generator (mulberry32): the same plants on every device, every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** More than any list above adds up to. */
const MOST_TREES_HA = 340, MOST_SMALL_HA = 1600;
/** A class's edge is this rough (m): its pixels are 30 m squares. */
const ROUGH_M = 22;

interface Choice { some: readonly Some[]; sum: number }

/** Plants for one tile: a dice throw for each place that could hold one, in an order that makes any first part of them a fair sample. */
export function plantsIn(a: PlantsAsk): TreeTile {
  const most = a.small ? MOST_SMALL_HA : MOST_TREES_HA, side = a.metres / SQUARES, spots = Math.round((most * side * side) / 10_000), tries = Math.ceil(spots * (a.part ?? 1));
  const choices = new Map<number, Choice>();
  const choose = (region: number, cover: number, band: number, crop: number): Choice => {
    const key = ((region * 32 + cover) * 4 + band) * 4 + crop;
    let c = choices.get(key);
    if (!c) {
      const some = a.small ? smallOf(region, cover, band, a.season, crop) : treesOf(region, cover, band, a.local);
      choices.set(key, c = { some, sum: some.reduce((s, x) => s + x[1], 0) });
    }
    return c;
  };
  const cell = (grid: ArrayLike<number>, n: number, u: number, v: number) => grid[Math.min(n - 1, Math.max(0, Math.floor(v * n))) * n + Math.min(n - 1, Math.max(0, Math.floor(u * n)))]!;
  const runs: { square: TreeSquare; bytes: number[] }[] = [];
  let count = 0;
  for (let q = 0; q < SQUARES * SQUARES; q++) {
    const column = q % SQUARES, row = Math.floor(q / SQUARES), r = rng(Math.floor(hash(a.x, a.y, q + (a.small ? 100 : 0)) * 4294967296));
    const lists = new Map<number, number[]>();
    let tried = 0, stood = 0;
    for (; tried < tries && stood < a.most; tried++) {
      // Every spot takes the same number of throws, whatever comes of it.
      const px = r(), py = r(), where = r(), which = r(), tall = r(), rx = r() - 0.5, ry = r() - 0.5;
      const u = (column + px) / SQUARES, v = (row + py) / SQUARES;
      const cover = cell(a.cover, a.coverSide, u + (rx * ROUGH_M) / a.metres, v + (ry * ROUGH_M) / a.metres);
      if (!cover || cover >= COVER.town) continue;
      let left = where, region = 0;
      for (let k = 1; k < REGIONS && !region; k++) {
        left -= (a.corners[0]![k]! * (1 - u) + a.corners[1]![k]! * u) * (1 - v) + (a.corners[2]![k]! * (1 - u) + a.corners[3]![k]! * u) * v;
        if (left < 0) region = k;
      }
      if (!region) continue;
      const lon = a.lonLat[0] + u * a.lonLat[2], lat = a.lonLat[1] - v * a.lonLat[3];
      const height = cell(a.heights, a.heightsSide, u, v) + wander(lon, lat) + (rx + ry) * MIX_M;
      const crop = cover === COVER.crops ? cropAt(lon, lat) : 0;
      const c = choose(region, cover, bandAt(height, a.treeline, dryBelow(lat)), crop);
      let pick = which * most, i = 0;
      if (pick >= c.sum) continue;
      while (pick >= c.some[i]![1]) pick -= c.some[i++]![1];
      if (a.blocked && cell(a.blocked, a.blockedSide, u, v) > 60) continue;
      const [kind, , low, high] = c.some[i]!, k = KINDS.indexOf(kind);
      let list = lists.get(k);
      if (!list) lists.set(k, list = []);
      list.push(Math.floor(px * 256), Math.floor(py * 256), Math.min(255, Math.max(1, Math.round((low + (high - low) * tall) / stepOf(k)))));
      stood++;
    }
    for (const [kind, bytes] of lists) {
      const n = bytes.length / TREE_BYTES;
      runs.push({ bytes, square: { column, row, start: count * TREE_BYTES, count: n, kind, total: Math.max(n, Math.round((n * spots) / tried)) } });
      count += n;
    }
  }
  const data = new Uint8Array(count * TREE_BYTES);
  for (const { square, bytes } of runs) data.set(bytes, square.start);
  return { data, squares: runs.map((x) => x.square), count };
}
