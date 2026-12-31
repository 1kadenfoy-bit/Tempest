// Draws the water's shape (water-picture.ts) and works out what the shore does
// to the waves (core/waves/shore-picture.ts) off the main thread, so the map
// keeps moving meanwhile. water-work.ts asks; the pieces of the map come from there.
import type { BBox } from '../../core/geo/grid-request';
import { shoreField, type ShoreField, type ShoreWave } from '../../core/waves/shore';
import { shorePicture, type ShoreAsk, type ShorePicture } from '../../core/waves/shore-picture';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';
import { SORTS, drawnShape } from './water-picture';

export interface ShapeAsk { box: BBox; zoom: number; side: number; sort: string }
export interface BendAsk { wet: Uint8Array; size: number; cell: number; waves: readonly ShoreWave[] }
export interface PieceAsk { z: number; x: number; y: number }
export type ToWorker = { id: number } & ({ shape: ShapeAsk } | { shore: ShoreAsk } | { bend: BendAsk } | { piece: ArrayBuffer } | { noPiece: string });
export type FromWorker = { id: number } & ({ shape: ShapeField } | { shore: ShorePicture | null } | { bend: ShoreField | null } | { error: string } | { want: PieceAsk });

const reply = self as unknown as { postMessage(a: FromWorker, move?: Transferable[]): void };
const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

let asked = 0;
const waiting = new Map<number, { done: (d: ArrayBuffer) => void; failed: (e: Error) => void }>();
const read = (z: number, x: number, y: number) => new Promise<ArrayBuffer>((done, failed) => { waiting.set(++asked, { done, failed }); reply.postMessage({ id: asked, want: { z, x, y } }); });

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data, { id } = m;
  if ('piece' in m || 'noPiece' in m) {
    const w = waiting.get(id);
    waiting.delete(id);
    if ('piece' in m) w?.done(m.piece); else w?.failed(new Error(m.noPiece));
    return;
  }
  try {
    if ('shape' in m) {
      const { box, zoom, side, sort } = m.shape, shape = await drawnShape(box, zoom, side, SORTS.find((s) => s.id === sort)!, read);
      reply.postMessage({ id, shape }, [shape.data.buffer as ArrayBuffer]);
    } else if ('shore' in m) {
      const shore = shorePicture(m.shore);
      reply.postMessage({ id, shore }, shore ? [shore.data.buffer as ArrayBuffer] : []);
    } else reply.postMessage({ id, bend: shoreField(m.bend.wet, m.bend.size, m.bend.cell, m.bend.waves) });
  } catch (err) { reply.postMessage({ id, error: said(err) }); }
};
