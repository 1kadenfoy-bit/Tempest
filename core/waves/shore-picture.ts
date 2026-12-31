// The shore round the 3D sea, from the picture of the water round the middle
// of the map: the water that belongs to it, how near each place is to the
// shore, and where that water lies open for the waves (core/waves/shore.ts).
import { blurred } from './drawn';
import { joined, nearestWet, type WaterGrid } from './growth';
import { shoreField, type ShoreField, type ShoreWave } from './shore';

/** Places looked at for the water's level, along each side. */
const LOOKS = 24;

export interface ShoreAsk {
  water: WaterGrid;
  /** How far the wash and the surf reach, in squares of the picture. */
  wash: number;
  surf: number;
  /** Squares of the picture to one of `open`, and the side of one of those (m). */
  coarser: number;
  cell: number;
  /** The waves to turn at the shore; none yet: null. */
  waves: readonly ShoreWave[] | null;
}

export interface ShorePicture {
  size: number;
  /** Four numbers a square: water, nearness to the wash, nearness to the surf, 255. */
  data: Uint8Array;
  /** Places well out on the water, and the water nearest to the middle, in squares of the picture. */
  out: [number, number][];
  middle: [number, number];
  open: Uint8Array;
  across: number;
  bend: ShoreField | null;
}

/** Null where there is no water near the middle. */
export function shorePicture({ water: g, wash: washTo, surf: surfTo, coarser, cell, waves }: ShoreAsk): ShorePicture | null {
  const n = g.width, tall = g.height, middle = nearestWet(g, n / 2, tall / 2, n / 4);
  // Lakes lie at other levels than the sea beside them: only the water nearest to the middle is lifted.
  const own = middle && joined(g, middle[0], middle[1]);
  if (!own) return null;
  // The blurs at half the size: they are wide.
  const hw = n >> 1, hh = tall >> 1, small = new Uint8Array(hw * hh), whole = g.data.map((v, i) => (own.data[i] ? v : 0)), data = new Uint8Array(n * tall * 4);
  for (let j = 0; j < hh; j++) for (let i = 0; i < hw; i++) small[j * hw + i] = whole[2 * j * n + 2 * i]!;
  const wash = blurred(small, hw, hh, washTo), surf = blurred(small, hw, hh, surfTo);
  for (let j = 0; j < tall; j++) for (let i = 0; i < n; i++) { const q = Math.min(hh - 1, j >> 1) * hw + Math.min(hw - 1, i >> 1), k = (j * n + i) * 4; data[k] = whole[j * n + i]!; data[k + 1] = wash[q]!; data[k + 2] = surf[q]!; data[k + 3] = 255; }
  const out: [number, number][] = [];
  for (let j = 0; j < LOOKS; j++) for (let i = 0; i < LOOKS; i++) {
    const px = ((i + 0.5) / LOOKS) * n, py = ((j + 0.5) / LOOKS) * tall, k = Math.floor(py) * n + Math.floor(px);
    if (data[k * 4 + 2]! >= 200 && whole[k]! >= 128) out.push([px, py]);
  }
  const across = Math.floor(n / coarser), open = new Uint8Array(across * across);
  for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) { let sum = 0; for (let k = 0; k < coarser * coarser; k++) sum += whole[(j * coarser + Math.floor(k / coarser)) * n + i * coarser + (k % coarser)]!; open[j * across + i] = sum >= coarser * coarser * 128 ? 1 : 0; }
  return { size: n, data, out, middle, open, across, bend: waves && shoreField(open, across, cell, waves) };
}
