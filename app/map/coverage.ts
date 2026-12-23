// Which survey Mapterhorn's terrain comes from at a place. Its tiles
// are pieced together from about 150 height models; where a country has laser
// scans it uses those, elsewhere coarser ones, and where nothing else exists
// the Copernicus satellite model, which reads the treetops in forest.
//
// Checked Dec 23, 2026:
// - download.mapterhorn.com/coverage.pmtiles holds each model's outline as
//   vector tiles (zoom 0 to 14, one layer, one field, "source"). The file is
//   342 MB, read by byte range: about 1 kB for a zoom 11 tile. It answers any page.
// - Outlines overlap; the finest model is the one in the tiles. Against the
//   1 m scans at 57,785 spots on BC trails the outlines were right at all but 45.
// - The source names and each model's resolution are in
//   download.mapterhorn.com/attribution.json. Those coarser than 5 m are
//   listed below. A name not listed is taken as a detailed survey: those are
//   the ones being added.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { FetchSource, PMTiles } from 'pmtiles';
import type { Ground } from '../../core/routes/ground';

const COVERAGE_URL = 'https://download.mapterhorn.com/coverage.pmtiles';
/** Outlines are read at this zoom: about 3 m apart, and one tile covers a day's hike. */
export const COVERAGE_ZOOM = 11;
const SATELLITE = 'glo30';
/** Height models with points 10 to 20 m apart or more (attribution.json, Dec 23, 2026). */
const COARSE = new Set(['aalv', 'aatw', 'at10', 'dkfaroe', 'is', 'isr10', 'jpdem10a', 'jpdem10b', 'nosvalbard', 'ptmadeira', 'rw', 'tinitaly', 'usgs3dep13']);

type Ring = readonly { x: number; y: number }[];
interface Outline { ground: Ground; rings: Ring[] }
/** One coverage tile's outlines, in the tile's own units (0 to `extent`). */
export interface CoverageTile { extent: number; outlines: Outline[] }

export function groundOf(source: string): Ground {
  return source === SATELLITE ? 'satellite' : COARSE.has(source) ? 'survey' : 'scan';
}

export function readCoverage(bytes: ArrayBuffer | Uint8Array): CoverageTile {
  const layer = new VectorTile(new PbfReader(bytes)).layers.coverage;
  const out: CoverageTile = { extent: layer?.extent ?? 4096, outlines: [] };
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    const ground = groundOf(String(f.properties.source));
    if (ground !== 'satellite') out.outlines.push({ ground, rings: f.loadGeometry() });
  }
  return out;
}

/** Inside a shape's rings, holes left out (even-odd). */
function inside(rings: readonly Ring[], x: number, y: number): boolean {
  let yes = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i]!, b = r[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) yes = !yes;
    }
  }
  return yes;
}

/** The finest ground at a spot of a tile, `u` and `v` from 0 to 1. */
export function groundIn(tile: CoverageTile, u: number, v: number): Ground {
  let got: Ground = 'satellite';
  for (const o of tile.outlines) {
    if (got === 'survey' && o.ground === 'survey') continue;
    if (!inside(o.rings, u * tile.extent, v * tile.extent)) continue;
    if (o.ground === 'scan') return 'scan';
    got = 'survey';
  }
  return got;
}

/** A detailed survey reaches part of the square from (u0, v0), `size` wide. */
export function scanTouches(tile: CoverageTile, u0: number, v0: number, size: number): boolean {
  const e = tile.extent, x0 = u0 * e, y0 = v0 * e, x1 = x0 + size * e, y1 = y0 + size * e;
  const scans = tile.outlines.filter((o) => o.ground === 'scan');
  if (scans.some((o) => o.rings.some((r) => r.some((p) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1)))) return true;
  // No corner of an outline inside: it covers the square, crosses it, or misses it.
  const N = 4;
  return scans.some((o) => {
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) if (inside(o.rings, x0 + ((x1 - x0) * i) / N, y0 + ((y1 - y0) * j) / N)) return true;
    return false;
  });
}

/** Which coverage tile holds a terrain tile of zoom 11 or closer, and where in it. */
export function withinCoverage(z: number, x: number, y: number): { x: number; y: number; u: number; v: number; size: number } {
  const n = 2 ** (z - COVERAGE_ZOOM);
  const cx = Math.floor(x / n), cy = Math.floor(y / n);
  return { x: cx, y: cy, u: x / n - cx, v: y / n - cy, size: 1 / n };
}

let archive: PMTiles | null = null;
const kept = new Map<string, Promise<CoverageTile>>();
const KEEP = 60;

/** The outlines in one zoom 11 tile. Kept while the app is open; a failed read is asked again next time. */
export function coverageTile(x: number, y: number): Promise<CoverageTile> {
  const key = `${x}/${y}`;
  let p = kept.get(key);
  if (!p) {
    archive ??= new PMTiles(new FetchSource(COVERAGE_URL));
    p = archive.getZxy(COVERAGE_ZOOM, x, y).then((t) => (t ? readCoverage(t.data) : { extent: 4096, outlines: [] }));
    p.catch(() => { kept.delete(key); archive = null; });
    kept.set(key, p);
    while (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  }
  return p;
}

/** Whether a terrain tile holds a detailed survey, so that reading it closer than zoom 12 shows more. */
export async function tileIsScanned(z: number, x: number, y: number): Promise<boolean> {
  const at = withinCoverage(z, x, y);
  return scanTouches(await coverageTile(at.x, at.y), at.u, at.v, at.size);
}
