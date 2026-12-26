// Works out the snow over the map (core/snow/map.ts) and the edges where
// cornices hang (core/snow/cornice.ts) off the main thread, so the map keeps
// moving meanwhile. app/snow/worker.ts asks.
import { ridgeEdges, type Edge, type HeightGrid } from '../../core/snow/cornice';
import { snowMap, type SnowMap, type SnowMapJob } from '../../core/snow/map';

export type SnowAsk = { id: number } & ({ job: SnowMapJob } | { ground: HeightGrid; lowest: number });
export interface SnowAnswer { id: number; map?: SnowMap; edges?: Edge[]; error?: string }

const reply = self as unknown as { postMessage(a: SnowAnswer, move: Transferable[]): void };
self.onmessage = (e: MessageEvent<SnowAsk>) => {
  const { id } = e.data;
  try {
    if ('job' in e.data) {
      const map = snowMap(e.data.job);
      reply.postMessage({ id, map }, [map.depth.buffer as ArrayBuffer]);
    } else reply.postMessage({ id, edges: ridgeEdges(e.data.ground, e.data.lowest) }, []);
  } catch (err) {
    reply.postMessage({ id, error: err instanceof Error ? err.message : String(err) }, []);
  }
};
