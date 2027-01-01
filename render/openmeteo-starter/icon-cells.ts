// DWD's ICON models on their own triangles.
//
// Since late 2026 Open-Meteo's files hold these models as DWD runs them: one
// long list of triangles ([1, 542040] for ICON-D2) in place of the rows and
// columns of latitude and longitude they had before. A file of its own gives each
// triangle's place. Here each cell of the old latitude and longitude grid, which the
// starter library still describes and everything above the reader works with,
// takes the value of the triangle nearest its middle: the two grids are
// equally fine, so a place reads its own triangle or one beside it.
//
// The places' files are 3 to 18 MB. Neighbouring triangles sit close together
// in the list, so with the outlines of its blocks (tools/icon-cells.mjs) only
// the blocks under the view are read, of the places and of the values alike.
import { OmDataType, type LruBlockCache, type OmFileReader } from '@openmeteo/file-reader';
import d2 from './icon-cells/dwd_icon_d2_native.bin?url';
import eu from './icon-cells/dwd_icon_eu_native.bin?url';
import world from './icon-cells/dwd_icon_global_native.bin?url';

export interface Span { start: number; end: number }
/** A plain grid of latitude and longitude, as the starter library describes one. */
export interface PlainGrid { nx: number; ny: number; latMin: number; lonMin: number; dx: number; dy: number }
/** The pieces of the list to read, and for each cell of the box which value of those pieces is its own (-1: outside the model). */
export interface CellPlan { spans: Span[]; from: Int32Array }

/** Triangles in one block (the files' own piece size). */
export const BLOCK = 400;
const OUTLINES: Record<string, { url: string; cells: number }> = {
  dwd_icon_d2_native: { url: d2, cells: 542_040 },
  dwd_icon_eu_native: { url: eu, cells: 768_608 },
  dwd_icon_global_native: { url: world, cells: 2_949_120 },
};

const outlines = new Map<string, Promise<Int16Array>>();
function outlinesOf(name: string): Promise<Int16Array> {
  let p = outlines.get(name);
  if (!p) {
    p = fetch(OUTLINES[name]!.url).then(async (res) => {
      if (!res.ok) throw new Error(`${name}: outlines ${res.status}`);
      return new Int16Array(await res.arrayBuffer());
    });
    p.catch(() => outlines.delete(name));
    outlines.set(name, p);
  }
  return p;
}

/** The blocks whose outline (west, south, east, north, in hundredths of a degree) touches a box, as pieces of the list; a single block between two is read too. */
export function spansIn(outline: ArrayLike<number>, cells: number, [w, s, e, n]: readonly [number, number, number, number]): Span[] {
  const out: Span[] = [];
  for (let b = 0; b * 4 < outline.length; b++) {
    const k = b * 4;
    if (outline[k]! > e * 100 || outline[k + 2]! < w * 100 || outline[k + 1]! > n * 100 || outline[k + 3]! < s * 100) continue;
    const last = out[out.length - 1], start = b * BLOCK, end = Math.min(cells, start + BLOCK);
    if (last && start - last.end <= BLOCK) last.end = end; else out.push({ start, end });
  }
  return out;
}

/** For each cell of the box (rows south to north), the nearest of the triangles at `lats` and `lons`; -1 with none within about two cells. */
export function nearestOf(lats: ArrayLike<number>, lons: ArrayLike<number>, grid: PlainGrid, rows: Span, cols: Span): Int32Array {
  const nx = cols.end - cols.start, ny = rows.end - rows.start;
  // The triangles by the cell they lie in: the first of each, then the next of the same cell.
  const first = new Int32Array(nx * ny).fill(-1), next = new Int32Array(lats.length).fill(-1);
  for (let k = 0; k < lats.length; k++) {
    const i = Math.round((lons[k]! - grid.lonMin) / grid.dx) - cols.start, j = Math.round((lats[k]! - grid.latMin) / grid.dy) - rows.start;
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
    next[k] = first[j * nx + i]!;
    first[j * nx + i] = k;
  }
  const from = new Int32Array(nx * ny).fill(-1);
  for (let j = 0; j < ny; j++) {
    const lat = grid.latMin + (rows.start + j) * grid.dy;
    // A degree of longitude is shorter away from the equator, so as many more cells are looked through.
    const narrow = Math.max(0.05, Math.cos((lat * Math.PI) / 180)), wide = Math.ceil(1 / narrow);
    for (let i = 0; i < nx; i++) {
      const lon = grid.lonMin + (cols.start + i) * grid.dx;
      let best = -1;
      for (let ring = 1; ring <= 2 && best < 0; ring++) {
        let least = Infinity;
        for (let b = Math.max(0, j - ring); b <= Math.min(ny - 1, j + ring); b++) for (let a = Math.max(0, i - ring * wide); a <= Math.min(nx - 1, i + ring * wide); a++) {
          for (let k = first[b * nx + a]!; k >= 0; k = next[k]!) {
            const d = ((lons[k]! - lon) * narrow) ** 2 + (lats[k]! - lat) ** 2;
            if (d < least) { least = d; best = k; }
          }
        }
      }
      from[j * nx + i] = best;
    }
  }
  return from;
}

/** Plans for the last boxes, newest last: one is the same for every variable and hour. */
const plans = new Map<string, Promise<CellPlan>>();
const MOST_PLANS = 48, MOST_CELLS = 5_000_000;

/** One list's pieces, one after another. */
export async function readSpans(list: OmFileReader, spans: readonly Span[]): Promise<Float32Array> {
  const parts = await Promise.all(spans.map((s) => list.read({ type: OmDataType.FloatArray, ranges: [{ start: 0, end: 1 }, s] }) as Promise<Float32Array>));
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

type Open = <T>(url: string, cache: LruBlockCache, use: (root: OmFileReader) => Promise<T>) => Promise<T>;

/** How to fill a box of the plain grid from a file of triangles; null for a file that has rows and columns. */
export function planFor(fileUrl: string, dims: readonly number[], grid: PlainGrid, [rows, cols]: readonly Span[], open: Open, cache: LruBlockCache): Promise<CellPlan> | null {
  const found = /^(.*)\/data(?:_spatial)?\/(\w+_native)\//.exec(fileUrl);
  if (!found || Number(dims[0]) !== 1 || !rows || !cols) return null;
  const name = found[2]!, known = OUTLINES[name];
  // Another mesh would put every value in a wrong place: better none.
  if (known?.cells !== Number(dims[1])) return Promise.reject(new Error(`${name}: ${String(dims[1])} cells, not ${known?.cells}`));
  const key = `${name}|${rows.start}-${rows.end}|${cols.start}-${cols.end}`;
  const kept = plans.get(key);
  if (kept) { plans.delete(key); plans.set(key, kept); return kept; }
  const plan = (async (): Promise<CellPlan> => {
    const pad = 2 * grid.dy, south = grid.latMin + rows.start * grid.dy - pad, north = grid.latMin + rows.end * grid.dy + pad;
    const padLon = pad / Math.max(0.05, Math.cos((Math.max(Math.abs(south), Math.abs(north)) * Math.PI) / 180));
    const spans = spansIn(await outlinesOf(name), known.cells, [grid.lonMin + cols.start * grid.dx - padLon, south, grid.lonMin + cols.end * grid.dx + padLon, north]);
    return open(`${found[1]}/data/${name}/static/coordinates.om`, cache, async (root) => {
      const at = async (v: string) => {
        const list = await root.getChildByName(v);
        if (!list) throw new Error(`${name}: no ${v}`);
        try { return await readSpans(list, spans); } finally { list.dispose(); }
      };
      const [lats, lons] = await Promise.all([at('lat'), at('lon')]);
      return { spans, from: nearestOf(lats, lons, grid, rows, cols) };
    });
  })();
  plan.catch(() => plans.delete(key));
  plans.set(key, plan);
  const size = (k: string) => k.split('|').slice(1).reduce((n, r) => { const [a, b] = r.split('-').map(Number); return n * (b! - a!); }, 1);
  let cells = [...plans.keys()].reduce((n, k) => n + size(k), 0);
  for (const k of plans.keys()) {
    if (k === key || (plans.size <= MOST_PLANS && cells <= MOST_CELLS)) break;
    plans.delete(k);
    cells -= size(k);
  }
  return plan;
}

export const fill = (values: Float32Array, from: Int32Array): Float32Array => Float32Array.from(from, (k) => (k < 0 ? NaN : values[k]!));
