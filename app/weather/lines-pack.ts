// What the page and the rain-or-snow worker (lines-worker.ts) say to each
// other (Performance fix 2, Dec 11), and the worker's side of it as a plain
// function, so a unit test can compare its answer with levelLine's
// (app/weather/lines-worker.test.ts).
import { lineHeights, linesFrom, type LineHeights, type LineKind, type LinePack, type LineResult } from '../map/freezing-line';
import type { Mosaic } from '../map/elevation';

/** One handover: the node grids of every model on screen, and the view's heights when the worker does not hold them yet. */
export interface LinesAsk {
  seq: number;
  /** The page's number for the mosaic (one per mosaic object). */
  mosaicId: number;
  /** Sent only when the worker holds another mosaic's heights. */
  mosaic?: Pick<Mosaic, 'merc' | 'width' | 'height' | 'data'>;
  maxSize: number;
  kinds: LineKind[];
  packs: LinePack[];
}

/** A LineResult as it crosses: In view's cells as one flat array (lon, lat, value per cell), handed over rather than copied. */
export interface PackedResult {
  lines: LineResult['lines'];
  cells: Float64Array;
  share: LineResult['share'];
}

export interface LinesAnswer {
  seq: number;
  /** The worker did not hold this mosaic's heights (the page then sends it again). */
  missing?: boolean;
  results: PackedResult[];
}

/** The worker keeps the coarse heights of the last mosaic only (a few hundred kB), not the mosaic. */
export interface WorkerHeights { current: { id: number; maxSize: number; hts: LineHeights } | null }

export function packResult(res: LineResult): PackedResult {
  const cells = new Float64Array(res.cells.length * 3);
  res.cells.forEach((c, i) => { cells[i * 3] = c.lon; cells[i * 3 + 1] = c.lat; cells[i * 3 + 2] = c.value; });
  return { lines: res.lines, cells, share: res.share };
}

export function unpackResult(p: PackedResult): LineResult {
  const n = p.cells.length / 3;
  const cells: LineResult['cells'] = new Array(n);
  for (let i = 0; i < n; i++) cells[i] = { lon: p.cells[i * 3]!, lat: p.cells[i * 3 + 1]!, value: p.cells[i * 3 + 2]! };
  return { lines: p.lines, cells, share: p.share };
}

/** The worker's answer to one handover. */
export function answerAsk(ask: LinesAsk, kept: WorkerHeights): LinesAnswer {
  if (ask.mosaic) kept.current = { id: ask.mosaicId, maxSize: ask.maxSize, hts: lineHeights(ask.mosaic, ask.maxSize) };
  const k = kept.current;
  if (!k || k.id !== ask.mosaicId || k.maxSize !== ask.maxSize) return { seq: ask.seq, missing: true, results: [] };
  return { seq: ask.seq, results: ask.packs.map((p) => packResult(linesFrom(p, k.hts, ask.kinds))) };
}

/** The answer's large arrays, handed over to the page rather than copied. */
export function transfers(a: LinesAnswer): ArrayBuffer[] {
  return a.results.flatMap((r) => [r.cells.buffer as ArrayBuffer, ...(r.share ? [r.share.data.buffer as ArrayBuffer] : [])]);
}
