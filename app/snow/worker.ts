// The Snow layer's one worker, and what is asked of it: the snow over the map,
// and the edges in the ground where cornices hang (snow-worker.ts).
import type { Edge, HeightGrid } from '../../core/snow/cornice';
import type { SnowMap, SnowMapJob } from '../../core/snow/map';
import type { SnowAnswer, SnowAsk } from './snow-worker';

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (a: SnowAnswer) => void; failed: (e: Error) => void }>();

function ask(what: (id: number) => SnowAsk, move: Transferable[] = []): Promise<SnowAnswer> {
  if (!worker) {
    worker = new Worker(new URL('./snow-worker.ts', import.meta.url), { type: 'module', name: 'snow' });
    worker.onmessage = (e: MessageEvent<SnowAnswer>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error === undefined) w?.done(e.data); else w?.failed(new Error(e.data.error));
    };
  }
  const id = ++asked;
  return new Promise((done, failed) => { waiting.set(id, { done, failed }); worker!.postMessage(what(id), move); });
}

export const runSnowMap = (job: SnowMapJob): Promise<SnowMap> => ask((id) => ({ id, job })).then((a) => a.map!);
/** The heights are handed over, not copied: the caller has them no more. */
export const findEdges = (ground: HeightGrid, lowest: number): Promise<Edge[]> => ask((id) => ({ id, ground, lowest }), [ground.data.buffer as ArrayBuffer]).then((a) => a.edges!);
