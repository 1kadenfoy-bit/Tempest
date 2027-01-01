// Where the ground is town and where it is water, for the pictures of the
// hikes: drawn from the map's pieces (town-tiles.ts reads them), in a worker
// (app/routes/picture-worker.ts). Reading the drawing back takes up to a
// second on a phone, and on the page it stopped the map (Kaden's recording, Dec 31).
import { builtUp, townOutlines, type Outlines } from './town-filter';

/** A box in Mercator, 0 to 1. */
export type Merc = readonly [number, number, number, number];
/** A piece of the base map, and its place among the `n` by `n` of its zoom. */
export interface TownPiece { x: number; y: number; n: number; data: ArrayBuffer }
/** The land cover's pieces, and the closer ones with the blocks, greens and water. */
export interface TownPieces { cover: TownPiece[]; near: TownPiece[] }

/** How wide the edge of a block is drawn (m): over the streets around it, and the blocks known by their buildings alone. */
const STREETS_M = 320;

/** 0 to 255 for town and for water, on a grid of `width` by `height` over the box. */
export function townAndWater(pieces: TownPieces, [x0, y0, x1, y1]: Merc, width: number, height: number, metresPerCell: number): { town: Uint8Array; water: Uint8Array } {
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  g.lineJoin = 'round';
  g.lineWidth = STREETS_M / metresPerCell;
  const path = (p: TownPiece, rings: Outlines) => {
    g.beginPath();
    for (const ring of rings) {
      ring.forEach((q, i) => g[i ? 'lineTo' : 'moveTo']((((p.x + q.x) / p.n - x0) / (x1 - x0)) * width, (((p.y + q.y) / p.n - y0) / (y1 - y0)) * height));
      g.closePath();
    }
    g.fill('evenodd');
  };
  const read255 = () => {
    const { data } = g.getImageData(0, 0, width, height), out = new Uint8Array(width * height);
    for (let k = 0; k < out.length; k++) out[k] = data[k * 4 + 3]!;
    return out;
  };
  const near = pieces.near.map((p) => ({ p, of: townOutlines(p.data) }));
  for (const p of pieces.cover) path(p, builtUp(p.data).outlines);
  for (const { p, of } of near) for (const b of of.blocks) { path(p, b); g.stroke(); }
  g.globalCompositeOperation = 'destination-out';
  for (const { p, of } of near) for (const b of of.greens) path(p, b);
  const town = read255();
  g.clearRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
  for (const { p, of } of near) for (const b of of.water) path(p, b);
  return { town, water: read255() };
}
