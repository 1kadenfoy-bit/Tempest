// Draws a hike's picture (core/routes/picture.ts) off the main thread, so the
// map keeps moving meanwhile. picture.ts asks.
import { hikePicture, type Picture, type Scene } from '../../core/routes/picture';
import { townAndWater, type Merc, type TownPieces } from '../map/town-picture';

export interface PictureAsk { scene: Omit<Scene, 'town' | 'water'>; merc: Merc; land: TownPieces | null; width: number; height: number }
export type PictureAnswer = { id: number } & ({ picture: Picture } | { error: string });

/** The picture, with its towns and lakes where the map's pieces could be read. */
export function pictureFrom({ scene, merc, land, width, height }: PictureAsk): Picture {
  const { ground } = scene;
  let got: ReturnType<typeof townAndWater> | null = null;
  // A picture without its towns and lakes is still the hike's mountain.
  try { got = land && townAndWater(land, merc, ground.width, ground.height, ground.cell); } catch { /* drawn without */ }
  return hikePicture({ ...scene, town: got?.town ?? null, water: got?.water ?? null }, width, height);
}

// Also loaded by the page, for a browser that cannot draw in a worker: only the worker listens.
if (typeof document === 'undefined') {
  const here = self as unknown as { onmessage: ((e: MessageEvent<PictureAsk & { id: number }>) => void) | null; postMessage(a: PictureAnswer, move?: Transferable[]): void };
  here.onmessage = ({ data: { id, ...ask } }) => {
    try {
      const picture = pictureFrom(ask);
      here.postMessage({ id, picture }, [picture.pixels.buffer as ArrayBuffer]);
    } catch (err) { here.postMessage({ id, error: err instanceof Error ? err.message : String(err) }); }
  };
}
