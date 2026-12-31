// A model's own ground under a terrain picture, worked out in a worker
// (ground-worker.ts): on the page it stopped the map for about 0.1 s at each
// new view of the Wind layer (Kaden's recording, Dec 31).
import type { Mosaic } from '../map/elevation';
import { groundRadius, modelGround } from '../map/wind-field';
import { stopwatch } from '../../core/perf/stopwatch';
import type { GroundAnswer, GroundAsk } from './ground-worker';

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (g: Float32Array) => void; failed: () => void }>();

function start(): Worker {
  const w = new Worker(new URL('./ground-worker.ts', import.meta.url), { type: 'module', name: 'model-ground' });
  w.onmessage = (e: MessageEvent<GroundAnswer>) => { waiting.get(e.data.id)?.done(e.data.ground); waiting.delete(e.data.id); };
  w.onerror = () => { if (worker === w) worker = null; w.terminate(); for (const x of waiting.values()) x.failed(); waiting.clear(); };
  return w;
}

/** The same numbers as modelGround; worked out on the page where the worker does not start. */
export async function groundLater(m: Mosaic, km: number): Promise<Float32Array> {
  worker ??= start();
  const to = worker, id = ++asked, answer = new Promise<Float32Array | null>((done) => { waiting.set(id, { done, failed: () => done(null) }); });
  to.postMessage({ id, data: m.data, width: m.width, height: m.height, radius: groundRadius(m, km) } satisfies GroundAsk);
  return (await stopwatch.wait('Wind: model ground smoothing, in a worker', answer)) ?? modelGround(m, km);
}
