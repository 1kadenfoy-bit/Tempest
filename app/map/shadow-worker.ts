// Mountain shadows worked out off the main thread (Performance task 3, Dec 11):
// the same shadowMask on the same grid (app/map/shadow-mask.ts), so the same
// shadows. What it does is answerShadowAsk, where the unit tests reach it
// without a worker.
import { answerShadowAsk, type ShadowAnswer, type ShadowAsk } from './shadow-mask';

const kept: Parameters<typeof answerShadowAsk>[1] = { current: null };

self.onmessage = (e: MessageEvent<ShadowAsk>) => {
  const answer: ShadowAnswer = answerShadowAsk(e.data, kept);
  (self as unknown as Worker).postMessage(answer, answer.rgba ? [answer.rgba.buffer] : []);
};
