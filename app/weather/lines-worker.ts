// Rain or snow at real height, worked out off the main thread (Performance
// fix 2, Dec 11): the same levelLine steps (app/map/freezing-line.ts) on the
// same numbers, so the map's colours, the lines and the readout are what they
// were (decision "Rain or snow", Nov 16). What it does is in lines-pack.ts
// (`answerAsk`), where the unit tests reach it without a worker.
import { answerAsk, transfers, type LinesAsk, type WorkerHeights } from './lines-pack';

const kept: WorkerHeights = { current: null };

self.onmessage = (e: MessageEvent<LinesAsk>) => {
  const answer = answerAsk(e.data, kept);
  (self as unknown as Worker).postMessage(answer, transfers(answer));
};
