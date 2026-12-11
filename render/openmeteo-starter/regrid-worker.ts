// Fitting a weather file to the map's grid, off the main thread (Performance
// fix 14, Dec 11): the same regridMany (index.ts) on the same numbers. On the
// globe and after long jumps it froze the app for 2 to 6 s at a time on
// Kaden's phone (docs/reports/performance/speed-test-dec-10.md).
import { answerRegrid, type RegridAsk } from './regrid-ask';

self.onmessage = (e: MessageEvent<RegridAsk>) => {
  const answer = answerRegrid(e.data);
  (self as unknown as Worker).postMessage(answer, Object.values(answer.values).map((a) => a.buffer as ArrayBuffer));
};
