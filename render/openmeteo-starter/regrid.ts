// Fitting weather files to the map's grid in background workers (Performance
// fix 14, Dec 11). The page hands over a file's model cells and gets back the
// grid; meanwhile the map keeps drawing. The same function either way
// (regridMany, index.ts): with no worker (a browser without one, or its file
// did not load) it runs here, as before.
import { regridMany, type NativeBox } from './index';
import type { RegridAnswer, RegridAsk } from './regrid-ask';
import { stopwatch } from '../../core/perf/stopwatch';

/** Two at once: a view's models and steps come in groups; more would only compete with the map for the phone's cores. */
const WORKERS = 2;

interface Slot { worker: Worker; busy: number }
let slots: Slot[] | null | undefined;
let nextId = 1;
const waiting = new Map<number, { slot: Slot; resolve: (v: Record<string, Float32Array>) => void; reject: (e: unknown) => void; ask: RegridAsk; handOver: boolean }>();

function here(ask: Pick<RegridAsk, 'box' | 'variables' | 'bbox' | 'nx' | 'ny' | 'mean' | 'missing'>): Record<string, Float32Array> {
  return stopwatch.time('Weather file: fit to the map grid', () => regridMany(ask.box, ask.variables, ask.bbox, ask.nx, ask.ny, ask.mean, ask.missing));
}

function start(): Slot[] | null {
  if (slots !== undefined) return slots;
  if (typeof Worker === 'undefined') return (slots = null);
  try {
    slots = Array.from({ length: WORKERS }, (_, k) => {
      const slot: Slot = { worker: new Worker(new URL('./regrid-worker.ts', import.meta.url), { type: 'module', name: `weather-grid-${k + 1}` }), busy: 0 };
      slot.worker.onmessage = (e: MessageEvent<RegridAnswer>) => {
        const job = waiting.get(e.data.id);
        if (!job) return;
        waiting.delete(e.data.id);
        slot.busy--;
        if (e.data.error) job.reject(new Error(e.data.error));
        else job.resolve(e.data.values);
      };
      // The worker's file did not load (offline before it was ever kept) or it failed: from now on, worked out here.
      slot.worker.onerror = (e) => {
        e.preventDefault?.();
        for (const s of slots ?? []) s.worker.terminate();
        slots = null;
        const left = [...waiting.values()];
        waiting.clear();
        for (const j of left) {
          // Arrays already handed over are gone from here: that read fails, and the fill's own retry reads the file again.
          if (j.handOver) { j.reject(new Error('the weather grid worker failed')); continue; }
          try { j.resolve(here(j.ask)); } catch (err) { j.reject(err); }
        }
      };
      return slot;
    });
  } catch {
    slots = null;
  }
  return slots;
}

/**
 * The variables of one file's model cells on a regular grid (as regridNative,
 * several at once). `handOver`: the box's arrays go to the worker without a
 * copy and must not be used again here (a box read for this alone).
 */
export function regridAsync(box: NativeBox, variables: readonly string[], bbox: [number, number, number, number], nx: number, ny: number, mean = false, missing = 0, handOver = false): Promise<Record<string, Float32Array>> {
  const ask: RegridAsk = { id: nextId++, box, variables: [...variables], bbox, nx, ny, mean, missing };
  const pool = start();
  if (!pool) {
    try { return Promise.resolve(here(ask)); } catch (err) { return Promise.reject(err); }
  }
  const t0 = stopwatch.start();
  // Only the variables asked travel; the least busy worker takes it.
  ask.box = { model: box.model, ranges: box.ranges, values: Object.fromEntries(ask.variables.flatMap((v) => (box.values[v] ? [[v, box.values[v]!]] : []))) };
  const slot = pool.reduce((a, b) => (b.busy < a.busy ? b : a));
  const p = new Promise<Record<string, Float32Array>>((resolve, reject) => {
    waiting.set(ask.id, { slot, resolve, reject, ask, handOver });
    slot.busy++;
    const transfer = handOver ? [...new Set(Object.values(ask.box.values).map((a) => a.buffer as ArrayBuffer))] : [];
    slot.worker.postMessage(ask, transfer);
  });
  stopwatch.stop('Weather file: fit to the map grid, hand over', t0);
  return stopwatch.wait('Weather file: fit to the map grid, in a worker', p);
}
