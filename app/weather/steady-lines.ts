// Hands the 0 °C and snow lines to their worker (steady-lines-worker.ts). One
// handover at a time: a newer one replaces an older one still waiting. Without a
// worker (a browser without one, or its file did not load) they are worked out here.
import { lineHeights, packLineGrid, steadyLines, type LineFeatures, type LineKind, type LinePack } from '../map/freezing-line';
import type { Mosaic } from '../map/elevation';
import type { NodeData } from '../data/profile-source';
import { unitSystem, type UnitSystem } from '../../core/units/format';

/** Grid cells across the longer side of the view and its margin: about one every 3 screen points on a phone. */
const MAX_SIZE = 900;

export type Lines = Record<LineKind, LineFeatures>;
export interface SteadyAsk {
  seq: number;
  mosaicKey: string;
  /** Sent only when the worker holds another view's terrain. */
  mosaic?: Pick<Mosaic, 'merc' | 'width' | 'height' | 'data'>;
  maxSize: number;
  kinds: LineKind[];
  packs: LinePack[];
  /** The labels' heights are written in the app's units, which a worker does not share. */
  units: UnitSystem;
}
export interface SteadyAnswer { seq: number; lines: Lines[] | null }

interface Job { m: Mosaic; kinds: LineKind[]; packs: LinePack[]; done: (lines: Lines[] | null) => void }

let worker: Worker | null | undefined;
let workerHas = '';
let seq = 0;
let busy: { job: Job; seq: number } | null = null;
let queued: Job | null = null;

function here(job: Job): Lines[] {
  const hts = lineHeights(job.m, MAX_SIZE);
  return job.packs.map((p) => steadyLines(p, hts, job.kinds));
}

function next(): void {
  const job = queued;
  queued = null;
  if (job) send(job);
}

function send(job: Job): void {
  if (!worker) { job.done(here(job)); return; }
  const ask: SteadyAsk = { seq: ++seq, mosaicKey: job.m.key, maxSize: MAX_SIZE, kinds: job.kinds, packs: job.packs, units: unitSystem() };
  if (workerHas !== job.m.key) {
    ask.mosaic = { merc: job.m.merc, width: job.m.width, height: job.m.height, data: job.m.data };
    workerHas = job.m.key;
  }
  busy = { job, seq: ask.seq };
  worker.postMessage(ask);
}

function startWorker(): void {
  if (worker !== undefined) return;
  worker = null;
  if (typeof Worker === 'undefined') return;
  try {
    worker = new Worker(new URL('./steady-lines-worker.ts', import.meta.url), { type: 'module', name: 'weather-lines' });
  } catch { return; }
  worker.onmessage = (e: MessageEvent<SteadyAnswer>) => {
    if (e.data.seq !== busy?.seq) return;
    const { job } = busy;
    busy = null;
    job.done(e.data.lines);
    next();
  };
  worker.onerror = (e) => {
    e.preventDefault?.();
    worker?.terminate();
    worker = null;
    const job = busy?.job;
    busy = null;
    if (job) job.done(here(job));
    next();
  };
}

/** The lines of each model's nodes over the terrain; null when a newer ask replaced this one. */
export function steadyLinesFor(grids: NodeData[], m: Mosaic, kinds: LineKind[]): Promise<Lines[] | null> {
  startWorker();
  return new Promise((done) => {
    const job: Job = { m, kinds, packs: grids.map((g) => packLineGrid(g)), done };
    if (!busy) { send(job); return; }
    queued?.done(null);
    queued = job;
  });
}
