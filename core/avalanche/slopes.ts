// Avalanche danger painted on the slopes (Kaden, Dec 15 2026): inside each
// forecast region, ground below treeline, at treeline and in the alpine takes
// the colour of that band's issued rating. Avalanche Canada gives the three
// bands no fixed heights. Since Dec 21 2026 the heights come from where the
// trees actually stop, for each slope's direction (core/avalanche/treeline.ts);
// until that file has loaded, and outside it, they fall back to each part of
// BC's typical treeline (core/elevation/bands.ts). Either way the app says
// they are approximate. The colours are the issuer's (DANGER_COLOURS);
// nothing is re-scored.

import { bandsAt } from '../elevation/bands';
import { latOf, lonOf, mercX, mercY } from '../geo/mercator';
import type { Band, Bulletin } from './danger';
import { aspectWeights, treeline, treelineWith, type TreelineGrid } from './treeline';

/** The treeline band spans this far below and above the region's typical treeline (m). */
export const TREELINE_HALF = 200;

/** Where the treeline band starts and the alpine starts, at a place (m, approximate). */
export interface BandHeights { treeline: number; alpine: number }

export function bandHeightsAt(lat: number, lon: number): BandHeights {
  const t = bandsAt(lat, lon).alpineBottom;
  return { treeline: t - TREELINE_HALF, alpine: t + TREELINE_HALF };
}

/**
 * The band heights for a bulletin's region: the issuer's own published
 * heights where it gives them (the US centres: the bottom of its middle and
 * upper bands), else where the trees stop at the place, for a slope facing
 * this way (degrees from north, downhill; null: any way), else the typical
 * treeline for that part of BC.
 */
export function bandHeightsFor(b: Pick<Bulletin, 'bandHeights'> | null | undefined, lat: number, lon: number, facing: number | null = null): BandHeights {
  const h = b?.bandHeights;
  if (h) return { treeline: h.tln[0], alpine: h.alp[0] };
  const g = treeline();
  return (g && treelineWith(g, lat, lon, aspectWeights(facing))) ?? bandHeightsAt(lat, lon);
}

/** Where a place's band heights come from: the issuer, the trees on the ground, or the typical treeline. */
export function bandHeightsSource(b: Pick<Bulletin, 'bandHeights'> | null | undefined, lat: number, lon: number): 'issuer' | 'trees' | 'typical' {
  if (b?.bandHeights) return 'issuer';
  const g = treeline();
  return g && treelineWith(g, lat, lon, null) ? 'trees' : 'typical';
}

/**
 * Each pixel's own band heights from the trees, for a Web Mercator box of
 * ground heights (rows north to south): [treeline, alpine] per pixel, NaN
 * where the grid has none. The way each pixel faces comes from its
 * neighbours' heights; flat ground takes all directions together.
 */
export function treelinePicture(g: TreelineGrid, heights: Float32Array, merc: readonly [number, number, number, number], width: number, height: number): Float32Array {
  const rows = treelineRows(g, heights, merc, width, height);
  for (;;) { const r = rows.next(); if (r.done) return r.value; }
}

/** The same, stopping after every row, so a page can draw in between. */
export function* treelineRows(g: TreelineGrid, heights: Float32Array, merc: readonly [number, number, number, number], width: number, height: number): Generator<void, Float32Array> {
  const out = new Float32Array(width * height * 2).fill(NaN);
  const [x0, y0, x1, y1] = merc;
  // Metres per pixel east-west at the equator; north-south is the same in Mercator, both shrink by cos(lat).
  const pxM = ((x1 - x0) * 40075016) / width, pyM = ((y1 - y0) * 40075016) / height;
  for (let j = 0; j < height; j++) {
    const lat = latOf(y0 + ((j + 0.5) / height) * (y1 - y0));
    const k = Math.cos((lat * Math.PI) / 180);
    const dx = pxM * k, dy = pyM * k;
    const jn = Math.max(0, j - 1), js = Math.min(height - 1, j + 1);
    for (let i = 0; i < width; i++) {
      const lon = lonOf(x0 + ((i + 0.5) / width) * (x1 - x0));
      const iw = Math.max(0, i - 1), ie = Math.min(width - 1, i + 1);
      const ge = (heights[j * width + ie]! - heights[j * width + iw]!) / ((ie - iw) * dx || 1);
      const gn = (heights[jn * width + i]! - heights[js * width + i]!) / ((js - jn) * dy || 1);
      const facing = Math.hypot(ge, gn) < 0.0875 ? null : ((Math.atan2(-ge, -gn) * 180) / Math.PI + 360) % 360;
      const h = treelineWith(g, lat, lon, aspectWeights(facing));
      if (h) { out[(j * width + i) * 2] = h.treeline; out[(j * width + i) * 2 + 1] = h.alpine; }
    }
    yield;
  }
  return out;
}

/** The band a height falls in. */
export function bandAtHeight(h: BandHeights, elevation: number): Band {
  return elevation >= h.alpine ? 'alp' : elevation >= h.treeline ? 'tln' : 'btl';
}

/** A region's outline as polygons of rings (lon, lat), the GeoJSON way. */
export type Polygons = number[][][][];

/**
 * Which region each pixel of a Web Mercator box falls in: one byte per pixel,
 * rows north to south, the region's index in `regions`, 255 outside all.
 * Scanline fill, even-odd across each region's rings, so holes stay empty.
 */
export function rasterRegions(regions: readonly Polygons[], merc: readonly [number, number, number, number], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height).fill(255);
  const [x0, y0, x1, y1] = merc;
  const sx = width / (x1 - x0), sy = height / (y1 - y0);
  regions.forEach((polys, index) => {
    if (index > 254) return;
    // Edges in pixel space.
    const edges: [number, number, number, number][] = [];
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    for (const poly of polys) for (const ring of poly) {
      for (let k = 0; k < ring.length - 1; k++) {
        const a = ring[k]!, b = ring[k + 1]!;
        const ax = (mercX(a[0]!) - x0) * sx, ay = (mercY(a[1]!) - y0) * sy;
        const bx = (mercX(b[0]!) - x0) * sx, by = (mercY(b[1]!) - y0) * sy;
        if (ay === by) continue;
        edges.push([ax, ay, bx, by]);
        top = Math.min(top, ay, by); bottom = Math.max(bottom, ay, by);
        left = Math.min(left, ax, bx); right = Math.max(right, ax, bx);
      }
    }
    if (bottom < 0 || top > height || right < 0 || left > width) return;
    const r0 = Math.max(0, Math.floor(top)), r1 = Math.min(height - 1, Math.ceil(bottom));
    const xs: number[] = [];
    for (let row = r0; row <= r1; row++) {
      const y = row + 0.5;
      xs.length = 0;
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k]! - 0.5)), c1 = Math.min(width - 1, Math.floor(xs[k + 1]! - 0.5));
        if (c1 >= c0) out.fill(index, row * width + c0, row * width + c1 + 1);
      }
    }
  });
  return out;
}

/**
 * One region's paint: its band heights and each band's colour as [r, g, b], or
 * null where the day has no rating. `fromTrees`: each pixel's own heights from
 * the trees (`treelinePicture`) win over `heights` where it has them.
 */
export interface RegionPaint { heights: BandHeights; colours: Record<Band, [number, number, number]> | null; fromTrees?: boolean }

/** "#ED1C24" → [237, 28, 36]. */
export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const BAND_INDEX: Record<Band, number> = { btl: 0, tln: 1, alp: 2 };
const BAND_OF = ['btl', 'tln', 'alp'] as const;

/**
 * The slopes' picture: each pixel in its region's colour for the band its
 * height is in, transparent outside the regions. Bands meet edge to edge with
 * no line between them (Kaden, Dec 15 2026: no white pixel outline); the map
 * smooths the picture when it draws it. `heights` rows north to south, the
 * same size as `regionOf`.
 */
export function slopePicture(heights: Float32Array, regionOf: Uint8Array, width: number, height: number, paint: readonly RegionPaint[], trees?: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const own: BandHeights = { treeline: 0, alpine: 0 };
  for (let i = 0; i < width * height; i++) {
    const r = regionOf[i]!;
    const p = r === 255 ? undefined : paint[r];
    if (!p?.colours) continue;
    let h = p.heights;
    if (p.fromTrees && trees && !Number.isNaN(trees[i * 2]!)) { own.treeline = trees[i * 2]!; own.alpine = trees[i * 2 + 1]!; h = own; }
    const c = p.colours[BAND_OF[BAND_INDEX[bandAtHeight(h, heights[i]!)]]!];
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}

/** Every k-th height, so the picture stays at most `max` pixels across. */
export function thin(data: Float32Array, width: number, height: number, max: number): { data: Float32Array; width: number; height: number; step: number } {
  const k = Math.max(1, Math.ceil(Math.max(width, height) / max));
  if (k === 1) return { data, width, height, step: 1 };
  const w = Math.floor(width / k), h = Math.floor(height / k);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = data[(y * k) * width + x * k]!;
  return { data: out, width: w, height: h, step: k };
}
