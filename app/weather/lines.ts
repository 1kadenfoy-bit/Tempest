// Rain or snow at real height for the fills (Performance fix 2, Dec 11): the
// page hands the node grids to a worker (lines-worker.ts) instead of working
// them out itself, so the map keeps drawing meanwhile. The same function on
// the same numbers (app/map/freezing-line.ts, levelLine): the map's colours,
// the lines and the readout are unchanged (decision "Rain or snow", Nov 16).
//
// - Nothing it reads changed (the same grids, terrain and lines asked for):
//   the last answer is used again, with no work at all.
// - One handover at a time: a newer one waiting replaces an older one not yet
//   started (whose fill is already out of date), so a pan never queues up
//   work for views already left.
// - No worker (a browser without one, or its file did not load): worked out
//   here, as before.
import { lineHeights, linesFrom, packLineGrid, type LineKind, type LinePack, type LineResult } from '../map/freezing-line';
import type { Mosaic } from '../map/elevation';
import type { NodeData } from '../data/profile-source';
import { unpackResult, type LinesAnswer, type LinesAsk } from './lines-pack';
import { stopwatch } from '../../core/perf/stopwatch';

const MAX_SIZE = 400;
/** Answers kept for the same inputs coming back (another layer, the step before). */
const RECENT = 4;

const mosaicIds = new WeakMap<Mosaic, number>();
let nextMosaic = 1;
const idOf = (m: Mosaic) => {
  let id = mosaicIds.get(m);
  if (id === undefined) mosaicIds.set(m, (id = nextMosaic++));
  return id;
};

/** The same bits (NaN included), four bytes at a time. */
const bits = (a: Float32Array) => new Uint32Array(a.buffer, a.byteOffset, a.length);
function sameArray(a: Float32Array | null, b: Float32Array | null): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  const x = bits(a), y = bits(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
const sameNumbers = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const samePack = (a: LinePack, b: LinePack) => a.nl === b.nl && sameNumbers(a.lons, b.lons) && sameNumbers(a.lats, b.lats) && sameArray(a.gh, b.gh) && sameArray(a.temp, b.temp) && sameArray(a.rh, b.rh);

const recent: { pack: LinePack; mosaicId: number; kinds: string; res: LineResult }[] = [];
function remember(pack: LinePack, mosaicId: number, kinds: string, res: LineResult): void {
  recent.unshift({ pack, mosaicId, kinds, res });
  recent.length = Math.min(recent.length, RECENT);
}

interface Job { packs: LinePack[]; m: Mosaic; mosaicId: number; kinds: LineKind[]; done: (res: LineResult[] | null) => void }

/** undefined: not started yet; null: none (worked out here). */
let worker: Worker | null | undefined;
/** The mosaic whose heights the worker holds. */
let workerHas = 0;
let seq = 0;
let busy: (Job & { seq: number }) | null = null;
let queued: Job | null = null;

function here(job: Job): LineResult[] {
  return stopwatch.time('Rain or snow at height', () => {
    const hts = lineHeights(job.m, MAX_SIZE);
    return job.packs.map((p) => linesFrom(p, hts, job.kinds));
  });
}

function startWorker(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker === 'undefined') return (worker = null);
  try {
    worker = new Worker(new URL('./lines-worker.ts', import.meta.url), { type: 'module', name: 'rain-or-snow' });
  } catch {
    return (worker = null);
  }
  worker.onmessage = (e: MessageEvent<LinesAnswer>) => {
    const job = busy;
    if (!job || e.data.seq !== job.seq) return;
    busy = null;
    if (e.data.missing) { workerHas = 0; send(job); return; }
    const results = stopwatch.time('Rain or snow at height: take the answer', () => e.data.results.map(unpackResult));
    job.done(results);
    next();
  };
  // The worker's file did not load (offline before it was ever kept) or it failed: from now on, worked out here.
  worker.onerror = (e) => {
    e.preventDefault?.();
    worker?.terminate();
    worker = null;
    const left = [busy, queued].filter((j): j is Job => !!j);
    busy = queued = null;
    for (const j of left) {
      try { j.done(here(j)); } catch (err) { console.error(err); j.done(null); }
    }
  };
  return worker;
}

function send(job: Job): void {
  const t0 = stopwatch.start();
  const ask: LinesAsk = { seq: ++seq, mosaicId: job.mosaicId, maxSize: MAX_SIZE, kinds: job.kinds, packs: job.packs };
  if (workerHas !== job.mosaicId) {
    ask.mosaic = { merc: job.m.merc, width: job.m.width, height: job.m.height, data: job.m.data };
    workerHas = job.mosaicId;
  }
  busy = { ...job, seq: ask.seq };
  worker!.postMessage(ask);
  stopwatch.stop('Rain or snow at height: hand over', t0);
}

function next(): void {
  const job = queued;
  queued = null;
  if (job && worker) send(job);
}

/**
 * Rain or snow at real height for each grid over the mosaic: the lines asked
 * for, In view's temperatures and the snow share (levelLine). Null when a
 * newer handover replaced this one before it started.
 */
export function linesFor(grids: NodeData[], m: Mosaic, kinds: LineKind[]): Promise<LineResult[] | null> {
  const t0 = stopwatch.start();
  const mosaicId = idOf(m);
  const kk = kinds.join(',');
  const packs = grids.map((g) => packLineGrid(g));
  const found = packs.map((p) => recent.find((r) => r.mosaicId === mosaicId && r.kinds === kk && samePack(r.pack, p))?.res ?? null);
  const todo = packs.filter((_, i) => !found[i]);
  stopwatch.stop('Rain or snow at height: check and pack', t0);
  if (!todo.length) return Promise.resolve(found as LineResult[]);
  const merge = (got: LineResult[]): LineResult[] => {
    let k = 0;
    return found.map((f, i) => {
      if (f) return f;
      const res = got[k++]!;
      remember(packs[i]!, mosaicId, kk, res);
      return res;
    });
  };
  const w = startWorker();
  if (!w) return Promise.resolve(merge(here({ packs: todo, m, mosaicId, kinds, done: () => undefined })));
  const p = new Promise<LineResult[] | null>((resolve, reject) => {
    const job: Job = { packs: todo, m, mosaicId, kinds, done: (got) => { try { resolve(got ? merge(got) : null); } catch (err) { reject(err); } } };
    if (busy) { queued?.done(null); queued = job; } else send(job);
  });
  return stopwatch.wait('Rain or snow at height: in a worker', p);
}
