// Lines on the map from the node profiles and the elevation mosaic, at a
// coarser grid than the GPU fill, smoothed for drawing:
// - the 0 °C line: where the terrain-corrected temperature crosses 0 °C,
//   labelled with the freezing level's height ("0 °C · 1,150 m");
// - the snow line: where the wet-bulb temperature at the terrain falls to
//   1.0 °C, labelled "Snow line · 1,000 m" (needs humidity at the nodes).
// Also returns the temperatures sampled over the screen, for In view.
import { cellOf, freezingLevel, interpolateProfile, isothermSegments, joinSegments, newProfile, sampleProfile, smoothLine, type NodeGrid } from '../../core/temperature/toposcale';
import { SNOW_WET_BULB, snowLine, wetBulb } from '../../core/temperature/wet-bulb';
import { formatElevation, formatTemp } from '../../core/units/format';
import { shareFromWetBulb } from '../../core/precip/type';
import { PROFILE_LEVELS } from '../../core/vocabulary';
import { fillLevels } from '../../core/temperature/profile';
import { profilesFromGround, type GroundCells } from '../../core/temperature/ground-profile';
import type { Mosaic } from './elevation';
import { stopwatch } from '../../core/perf/stopwatch';
import { latOf, mercY } from '../../core/geo/mercator';


export type LineKind = '0c' | 'wetbulb';

export type LineFeatures = { type: 'FeatureCollection'; features: { type: 'Feature'; properties: { label: string }; geometry: { type: 'LineString'; coordinates: [number, number][] } }[] };

export interface LineResult {
  /** One collection per line asked for (the snow line needs humidity at the nodes; without it, it is empty). */
  lines: Record<LineKind, LineFeatures>;
  /** Temperature at the terrain on the coarse grid, with each cell's place. */
  cells: { lon: number; lat: number; value: number }[];
  /**
   * Snow share at the terrain (wet-bulb rule, core/precip/type.ts), on the same
   * grid, rows north to south over the mosaic's box; null without humidity.
   */
  share: { merc: [number, number, number, number]; width: number; height: number; data: Float32Array } | null;
}

/**
 * The node grid's numbers that levelLine reads, in flat arrays a worker can
 * take (Performance fix 2, Dec 11): each node's heights and temperatures,
 * `nl` a node, and its humidity at each level (PROFILE_LEVELS.length a node,
 * levels a model does not carry filled in), or null when any node lacks it.
 */
export interface LinePack {
  lons: number[];
  lats: number[];
  nl: number;
  gh: Float32Array;
  temp: Float32Array;
  rh: Float32Array | null;
}

export function packLineGrid(grid: NodeGrid & { values?: Record<string, number>[] }): LinePack {
  const nl = grid.profiles[0]!.gh.length;
  const count = grid.profiles.length;
  const gh = new Float32Array(count * nl);
  const temp = new Float32Array(count * nl);
  grid.profiles.forEach((p, n) => { gh.set(p.gh, n * nl); temp.set(p.temp, n * nl); });
  // Levels a model does not carry (HRRR's lowest three) filled in from its others, as its temperatures are (core/temperature/profile.ts).
  const rhOf = (n: number) => { const a = Float32Array.from(PROFILE_LEVELS, (l) => grid.values?.[n]?.[`relative_humidity_${l}hPa`] ?? NaN); fillLevels([a]); return a; };
  const each = grid.profiles.map((_, n) => rhOf(n));
  const L = PROFILE_LEVELS.length;
  let rh: Float32Array | null = null;
  if (each.every((a) => a.every(Number.isFinite))) {
    rh = new Float32Array(count * L);
    each.forEach((a, n) => rh!.set(a, n * L));
  }
  return { lons: grid.lons, lats: grid.lats, nl, gh, temp, rh };
}

/** The ground height under each cell of levelLine's coarse grid (the mean of the mosaic's pixels in it, below sea level as 0), rows north to south. */
export interface LineHeights { merc: [number, number, number, number]; w: number; h: number; z: Float64Array }

export function lineHeights(m: Pick<Mosaic, 'merc' | 'width' | 'height' | 'data'>, maxSize = 400): LineHeights {
  const step = Math.max(1, Math.ceil(Math.max(m.width, m.height) / maxSize));
  const w = Math.floor(m.width / step);
  const h = Math.floor(m.height / step);
  const z = new Float64Array(w * h);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      let s = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) s += Math.max(0, m.data[(r * step + dy) * m.width + c * step + dx]!);
      z[r * w + c] = s / (step * step);
    }
  }
  return { merc: m.merc, w, h, z };
}

/** A model without height data: its 2 m values, and the nodes to work its temperatures by height out at. */
export interface CellPack { lons: number[]; lats: number[]; cells: GroundCells }

/** steadyLines from either kind of model: nodes that carry levels, or 2 m values (core/temperature/ground-profile.ts). */
export function linesOfModel(p: LinePack | CellPack, hts: LineHeights, kinds: readonly LineKind[]): Record<LineKind, LineFeatures> {
  const pack = 'cells' in p ? profilesFromGround(p.cells, p.lons, p.lats) : p;
  return pack ? steadyLines(pack, hts, kinds) : { '0c': { type: 'FeatureCollection', features: [] }, wetbulb: { type: 'FeatureCollection', features: [] } };
}

/** Grid cells across one profile's block in steadyLines: the profile varies over kilometres, the ground over metres. */
const BLOCK = 8;
/** Lines shorter than this many grid cells are left out (a knoll's ring too small to read). */
const SHORTEST = 14;

/**
 * The 0 °C and snow lines alone, drawn fine enough to follow the ground like
 * contour lines (Kaden, Dec 22 2026). The same rules as linesFrom: each spot's
 * temperature (or wet-bulb) is read from the profile at its real height, and
 * the line is where it crosses 0 °C (or the snow line's 1.0 °C). The profile is
 * worked out once per small block instead of once per cell, so the grid can be
 * several times finer for the same work.
 */
export function steadyLines(pack: LinePack, hts: LineHeights, kinds: readonly LineKind[]): Record<LineKind, LineFeatures> {
  const { w, h } = hts;
  const [x0, y0, x1, y1] = hts.merc;
  const lonAt = (px: number) => (x0 + (px / w) * (x1 - x0)) * 360 - 180;
  const latAt = (py: number) => latOf(y0 + (py / h) * (y1 - y0));
  const nl = pack.nl;
  const nx = pack.lons.length;
  const rh = pack.rh;
  const gh = new Float32Array(nl), temp = new Float32Array(nl), hum = new Float32Array(nl);
  /** The profile at a place, blended from the four nodes round it. */
  const profileAt = (lon: number, lat: number) => {
    const [iLat, wLat] = cellOf(pack.lats, lat), [iLon, wLon] = cellOf(pack.lons, lon);
    const n = iLat * nx + iLon;
    const a = (1 - wLat) * (1 - wLon), b = (1 - wLat) * wLon, c = wLat * (1 - wLon), d = wLat * wLon;
    const mix = (v: Float32Array, k: number) => a * v[n * nl + k]! + b * v[(n + 1) * nl + k]! + c * v[(n + nx) * nl + k]! + d * v[(n + nx + 1) * nl + k]!;
    for (let k = 0; k < nl; k++) {
      gh[k] = mix(pack.gh, k);
      temp[k] = mix(pack.temp, k);
      if (rh) hum[k] = mix(rh, k);
    }
  };
  const cold = kinds.includes('0c') ? new Float32Array(w * h) : null;
  const snow = kinds.includes('wetbulb') && rh ? new Float32Array(w * h) : null;
  for (let r0 = 0; r0 < h; r0 += BLOCK) {
    for (let c0 = 0; c0 < w; c0 += BLOCK) {
      const r1 = Math.min(h, r0 + BLOCK), c1 = Math.min(w, c0 + BLOCK);
      profileAt(lonAt((c0 + c1) / 2), latAt((r0 + r1) / 2));
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          const i = r * w + c, z = hts.z[i]!;
          const t = sampleProfile(gh, temp, z);
          if (cold) cold[i] = t;
          // The wet-bulb is never above the air's own temperature: colder than the snow line is snow without working it out.
          if (snow) snow[i] = (t < SNOW_WET_BULB ? t : wetBulb(t, sampleProfile(gh, hum, z))) - SNOW_WET_BULB;
        }
      }
    }
  }
  const [west, east] = [pack.lons[0]!, pack.lons[nx - 1]!], [south, north] = [pack.lats[0]!, pack.lats[pack.lats.length - 1]!];
  const contour = (kind: LineKind, field: Float32Array | null): LineFeatures => {
    const features: LineFeatures['features'] = [];
    for (const raw of field ? joinSegments(isothermSegments(field, w, h, 0)) : []) {
      if (raw.length / 2 < SHORTEST) continue;
      const line = smoothLine(raw, 0.6);
      const coords: [number, number][] = [];
      for (let i = 0; i < line.length; i += 2) coords.push([lonAt(line[i]!), latAt(line[i + 1]!)]);
      const mid = coords[Math.floor(coords.length / 2)]!;
      if (mid[0] < west || mid[0] > east || mid[1] < south || mid[1] > north) continue;
      // The level's height where the label sits.
      profileAt(mid[0], mid[1]);
      const height = kind === 'wetbulb' ? snowLine({ gh, temp, rh: hum }) : freezingLevel({ gh, temp });
      const name = kind === 'wetbulb' ? 'Snow line' : formatTemp(0);
      features.push({ type: 'Feature', properties: { label: height === null ? name : `${name} · ${formatElevation(Math.round(height / 10) * 10)}` }, geometry: { type: 'LineString', coordinates: coords } });
    }
    return { type: 'FeatureCollection', features };
  };
  return { '0c': contour('0c', cold), wetbulb: contour('wetbulb', snow) };
}

/** levelLine from its inputs packed (packLineGrid, lineHeights): the same steps in the same order, in a worker or here. */
export function linesFrom(pack: LinePack, hts: LineHeights, kinds: readonly LineKind[]): LineResult {
  const { w, h } = hts;
  const [x0, y0, x1, y1] = hts.merc;
  const colLons = Array.from({ length: w }, (_, c) => (x0 + ((c + 0.5) / w) * (x1 - x0)) * 360 - 180);
  const rowLats = Array.from({ length: h }, (_, r) => latOf(y0 + ((r + 0.5) / h) * (y1 - y0)));
  const nl = pack.nl;
  const L = PROFILE_LEVELS.length;
  const count = pack.gh.length / nl;
  const grid: NodeGrid = {
    lons: pack.lons,
    lats: pack.lats,
    profiles: Array.from({ length: count }, (_, n) => ({ gh: pack.gh.subarray(n * nl, (n + 1) * nl), temp: pack.temp.subarray(n * nl, (n + 1) * nl) })),
  };
  const hasRh = pack.rh !== null;
  const rh = hasRh ? Array.from({ length: count }, (_, n) => pack.rh!.subarray(n * L, (n + 1) * L)) : [];
  const nx = grid.lons.length;
  const prof = newProfile(nl);
  const rhP = new Float32Array(nl);
  // Values whose 0 marks each line: temperature (0 °C), or wet-bulb minus the snow line's 1.0 °C.
  const snowField = kinds.includes('wetbulb') && hasRh ? new Float32Array(w * h) : null;
  const temps = new Float32Array(w * h);
  const share = hasRh ? new Float32Array(w * h) : null;
  for (let r = 0; r < h; r++) {
    const [iLat, wLat] = cellOf(grid.lats, rowLats[r]!);
    for (let c = 0; c < w; c++) {
      const [iLon, wLon] = cellOf(grid.lons, colLons[c]!);
      const z = hts.z[r * w + c]!;
      interpolateProfile(grid, iLat, wLat, iLon, wLon, prof);
      const t = sampleProfile(prof.gh, prof.temp, z);
      temps[r * w + c] = t;
      let tw = NaN;
      if (hasRh) {
        const n00 = iLat * nx + iLon;
        const ws = [(1 - wLat) * (1 - wLon), (1 - wLat) * wLon, wLat * (1 - wLon), wLat * wLon];
        const ns = [n00, n00 + 1, n00 + nx, n00 + nx + 1];
        for (let k = 0; k < nl; k++) rhP[k] = ns.reduce((a, n, j) => a + ws[j]! * rh[n]![k]!, 0);
        tw = wetBulb(t, sampleProfile(prof.gh, rhP, z));
        share![r * w + c] = shareFromWetBulb(tw);
      }
      if (snowField) snowField[r * w + c] = tw - SNOW_WET_BULB;
    }
  }
  const inside = (lon: number, lat: number) => lon >= grid.lons[0]! && lon <= grid.lons[nx - 1]! && lat >= grid.lats[0]! && lat <= grid.lats[grid.lats.length - 1]!;
  const toLonLat = (px: number, py: number): [number, number] => [(x0 + (px / w) * (x1 - x0)) * 360 - 180, latOf(y0 + (py / h) * (y1 - y0))];
  const contour = (kind: LineKind, field: Float32Array): LineFeatures => {
  const features: LineFeatures['features'] = [];
  for (const raw of joinSegments(isothermSegments(field, w, h, 0))) {
    if (raw.length < 8) continue; // specks
    const line = smoothLine(raw, 1.2);
    const coords: [number, number][] = [];
    for (let i = 0; i < line.length; i += 2) coords.push(toLonLat(line[i]!, line[i + 1]!));
    const mid = coords[Math.floor(coords.length / 2)]!;
    if (!inside(mid[0], mid[1])) continue;
    // The level's height where the label sits.
    const [iLat, wLat] = cellOf(grid.lats, mid[1]);
    const [iLon, wLon] = cellOf(grid.lons, mid[0]);
    interpolateProfile(grid, iLat, wLat, iLon, wLon, prof);
    let height: number | null;
    if (kind === 'wetbulb') {
      const n00 = iLat * nx + iLon;
      const ws = [(1 - wLat) * (1 - wLon), (1 - wLat) * wLon, wLat * (1 - wLon), wLat * wLon];
      const ns = [n00, n00 + 1, n00 + nx, n00 + nx + 1];
      const rr = Float32Array.from({ length: nl }, (_, k) => ns.reduce((a, n, j) => a + ws[j]! * rh[n]![k]!, 0));
      height = snowLine({ ...prof, rh: rr });
    } else height = freezingLevel(prof);
    const name = kind === 'wetbulb' ? 'Snow line' : formatTemp(0);
    features.push({ type: 'Feature', properties: { label: height === null ? name : `${name} · ${formatElevation(Math.round(height / 10) * 10)}` }, geometry: { type: 'LineString', coordinates: coords } });
  }
  return { type: 'FeatureCollection', features };
  };
  const none: LineFeatures = { type: 'FeatureCollection', features: [] };
  const lines: Record<LineKind, LineFeatures> = {
    '0c': kinds.includes('0c') ? contour('0c', temps) : none,
    wetbulb: snowField ? contour('wetbulb', snowField) : none,
  };
  const cells: LineResult['cells'] = [];
  for (let r = 0; r < h; r += 2) for (let c = 0; c < w; c += 2) cells.push({ lon: colLons[c]!, lat: rowLats[r]!, value: temps[r * w + c]! });
  return { lines, cells, share: share ? { merc: hts.merc, width: w, height: h, data: share } : null };
}

function levelLineUntimed(grid: NodeGrid & { values?: Record<string, number>[] }, m: Mosaic, kinds: readonly LineKind[], maxSize = 400): LineResult {
  return linesFrom(packLineGrid(grid), lineHeights(m, maxSize), kinds);
}

/** A field of the model's own 2 m values for one piece of the view, and how far to shift it to where the screen shows it (core/geo/grid-request.ts). */
export interface GroundPiece {
  bbox: [number, number, number, number];
  nx: number;
  ny: number;
  /** Rows south to north; NaN off the model's area. */
  temp: Float32Array;
  /** 2 m humidity (%), when the model's file has it. */
  rh?: Float32Array;
  shift: number;
}


/**
 * Zoomed out on the globe (below zoom 4, Dec 4, globe task 8; Kaden: "the
 * model's own 2 m values"): the same lines and snow share as levelLine, from
 * the model's own 2 m temperature and humidity on its own ground rather than
 * from node profiles over the terrain. The 0 °C line is where the 2 m
 * temperature crosses 0 °C; the snow line where the 2 m wet-bulb falls to
 * 1.0 °C (the same rule, so the line and the rain/snow colours agree). The
 * labels carry no height: zoomed out there is no level height to give.
 * `screen`: west, south, east, north on screen, for In view's temperatures.
 */
function groundLinesUntimed(pieces: readonly GroundPiece[], kinds: readonly LineKind[], screen: [number, number, number, number]): LineResult {
  const none = (): LineFeatures => ({ type: 'FeatureCollection', features: [] });
  const lines: Record<LineKind, LineFeatures> = { '0c': none(), wetbulb: none() };
  const hasRh = pieces.length > 0 && pieces.every((p) => !!p.rh);
  const tw = pieces.map((p) => (hasRh ? Float32Array.from(p.temp, (t, i) => wetBulb(t, p.rh![i]!)) : null));
  for (const [k, p] of pieces.entries()) {
    const [w, s, e, n] = p.bbox;
    const toLonLat = (x: number, y: number): [number, number] => [w + ((x + 0.5) / p.nx) * (e - w) + p.shift, s + ((y + 0.5) / p.ny) * (n - s)];
    const contour = (kind: LineKind, field: ArrayLike<number>, level: number) => {
      for (const raw of joinSegments(isothermSegments(field, p.nx, p.ny, level))) {
        if (raw.length < 8) continue; // specks
        const line = smoothLine(raw, 1.2);
        const coords: [number, number][] = [];
        for (let i = 0; i < line.length; i += 2) coords.push(toLonLat(line[i]!, line[i + 1]!));
        lines[kind].features.push({ type: 'Feature', properties: { label: kind === 'wetbulb' ? 'Snow line' : formatTemp(0) }, geometry: { type: 'LineString', coordinates: coords } });
      }
    };
    if (kinds.includes('0c')) contour('0c', p.temp, 0);
    if (kinds.includes('wetbulb') && tw[k]) contour('wetbulb', tw[k]!, SNOW_WET_BULB);
  }
  // In view: the temperatures on screen (at most about 10,000 cells).
  const cells: LineResult['cells'] = [];
  const onScreen = pieces.reduce((a, p) => a + p.nx * p.ny, 0);
  const stride = Math.max(1, Math.ceil(Math.sqrt(onScreen / 10_000)));
  for (const p of pieces) {
    const [w, s, e, n] = p.bbox;
    for (let j = 0; j < p.ny; j += stride) {
      const lat = s + ((j + 0.5) / p.ny) * (n - s);
      if (lat < screen[1] || lat > screen[3]) continue;
      for (let i = 0; i < p.nx; i += stride) {
        const lon = w + ((i + 0.5) / p.nx) * (e - w);
        if (lon + p.shift < screen[0] || lon + p.shift > screen[2]) continue;
        const t = p.temp[j * p.nx + i]!;
        if (Number.isFinite(t)) cells.push({ lon, lat, value: t });
      }
    }
  }
  // The snow share over all the pieces, on one Web Mercator raster (rows north to south), from each pixel's own cell.
  let share: LineResult['share'] = null;
  if (hasRh) {
    const west = Math.min(...pieces.map((p) => p.bbox[0] + p.shift)), east = Math.max(...pieces.map((p) => p.bbox[2] + p.shift));
    const south = Math.min(...pieces.map((p) => p.bbox[1])), north = Math.max(...pieces.map((p) => p.bbox[3]));
    const merc: [number, number, number, number] = [(west + 180) / 360, mercY(north), (east + 180) / 360, mercY(south)];
    const cellsAcross = pieces.reduce((a, p) => a + p.nx, 0);
    const width = Math.min(1024, cellsAcross * 2), height = Math.min(1024, Math.max(...pieces.map((p) => p.ny)) * 2);
    const data = new Float32Array(width * height).fill(-1);
    for (let r = 0; r < height; r++) {
      const lat = latOf(merc[1] + ((r + 0.5) / height) * (merc[3] - merc[1]));
      for (let c = 0; c < width; c++) {
        const lon = west + ((c + 0.5) / width) * (east - west);
        for (const [k, p] of pieces.entries()) {
          const [w, s, e, n] = p.bbox;
          const x = Math.floor(((lon - p.shift - w) / (e - w)) * p.nx), y = Math.floor(((lat - s) / (n - s)) * p.ny);
          if (x < 0 || y < 0 || x >= p.nx || y >= p.ny) continue;
          const t = tw[k]![y * p.nx + x]!;
          // A piece with no value here (another model's part of the screen, Dec 5): the next piece may have one.
          if (!Number.isFinite(t)) continue;
          data[r * width + c] = shareFromWetBulb(t);
          break;
        }
      }
    }
    share = { merc, width, height, data };
  }
  return { lines, cells, share };
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const levelLine = stopwatch.timed('Rain or snow at height', levelLineUntimed);
export const groundLines = stopwatch.timed('Rain or snow line, zoomed out', groundLinesUntimed);
