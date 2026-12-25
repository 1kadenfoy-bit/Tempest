// Works out the snow over the map off the main thread (core/snow/map.ts), so
// the map keeps moving meanwhile. app/snow/map-snow.ts asks.
import { snowMap, type SnowMap, type SnowMapJob } from '../../core/snow/map';

export interface SnowAsk { id: number; job: SnowMapJob }
export interface SnowAnswer { id: number; map?: SnowMap; error?: string }

const reply = self as unknown as { postMessage(a: SnowAnswer, move: Transferable[]): void };
self.onmessage = (e: MessageEvent<SnowAsk>) => {
  try {
    const map = snowMap(e.data.job);
    reply.postMessage({ id: e.data.id, map }, [map.depth.buffer as ArrayBuffer]);
  } catch (err) {
    reply.postMessage({ id: e.data.id, error: err instanceof Error ? err.message : String(err) }, []);
  }
};
