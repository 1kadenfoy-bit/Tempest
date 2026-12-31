// Smooths the terrain to a model's own ground (core/wind/wind.ts) off the main
// thread: a view's picture holds up to 6.5 million heights. fills.ts asks,
// through model-ground.ts.
import { smoothGround } from '../../core/wind/wind';

export interface GroundAsk { id: number; data: Float32Array; width: number; height: number; radius: number }
export interface GroundAnswer { id: number; ground: Float32Array }

const reply = self as unknown as { postMessage(a: GroundAnswer, move: Transferable[]): void };
self.onmessage = (e: MessageEvent<GroundAsk>) => {
  const { id, data, width, height, radius } = e.data, ground = smoothGround(data, width, height, radius);
  reply.postMessage({ id, ground }, [ground.buffer as ArrayBuffer]);
};
