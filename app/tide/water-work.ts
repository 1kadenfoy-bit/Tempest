// What is asked of the water's one worker (water-worker.ts): the shape of the
// water in a box, the shore round the 3D sea, and how it turns the waves. The
// worker asks back for the pieces of the map, which only the page can read.
// Where a browser cannot draw in a worker, the page draws, as before Dec 31.
import type { ShoreField } from '../../core/waves/shore';
import type { ShoreAsk, ShorePicture } from '../../core/waves/shore-picture';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';
import { mapPiece } from '../map/town-tiles';
import { SORTS, drawnShape } from './water-picture';
import type { BendAsk, FromWorker, ShapeAsk, ToWorker } from './water-worker';

type Answer = Exclude<FromWorker, { want: unknown } | { error: string }>;
let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (a: Answer) => void; failed: (e: Error) => void }>();
/** An ask without its number. */
type Ask = { shape: ShapeAsk } | { shore: ShoreAsk } | { bend: BendAsk };

function start(): Worker {
  const w = new Worker(new URL('./water-worker.ts', import.meta.url), { type: 'module', name: 'water' });
  const send = (m: ToWorker, move: Transferable[] = []) => w.postMessage(m, move);
  w.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data, { id } = m;
    if ('want' in m) {
      mapPiece(m.want.z, m.want.x, m.want.y).then((piece) => send({ id, piece }, [piece]), (err: unknown) => send({ id, noPiece: err instanceof Error ? err.message : String(err) }));
      return;
    }
    const asker = waiting.get(id);
    waiting.delete(id);
    if ('error' in m) asker?.failed(new Error(m.error)); else asker?.done(m);
  };
  // The worker did not load (the app was updated meanwhile): nothing is left waiting, and the next ask starts another.
  w.onerror = () => {
    if (worker === w) worker = null;
    w.terminate();
    for (const x of waiting.values()) x.failed(new Error('the water’s worker stopped'));
    waiting.clear();
  };
  return w;
}

function ask(what: Ask, move: Transferable[] = []): Promise<Answer> {
  worker ??= start();
  const id = ++asked, to = worker;
  return new Promise((done, failed) => { waiting.set(id, { done, failed }); to.postMessage({ id, ...what } satisfies ToWorker, move); });
}

export async function askShape(shape: ShapeAsk): Promise<ShapeField> {
  if (typeof OffscreenCanvas === 'undefined') return drawnShape(shape.box, shape.zoom, shape.side, SORTS.find((s) => s.id === shape.sort)!, mapPiece);
  return ((await ask({ shape })) as { shape: ShapeField }).shape;
}
/** The water's picture is handed over, not copied: the caller has it no more. */
export const askShore = async (shore: ShoreAsk): Promise<ShorePicture | null> => ((await ask({ shore }, [shore.water.data.buffer as ArrayBuffer])) as { shore: ShorePicture | null }).shore;
export const askBend = async (bend: BendAsk): Promise<ShoreField | null> => ((await ask({ bend })) as { bend: ShoreField | null }).bend;
