// Where the moving crests stand on the map: a loose, steady lattice over the
// view, so that they stay put while the map is dragged, each with the waves
// under it. Pure numbers, no UI.
export interface Crest { /** Web Mercator, 0 to 1. */ x: number; y: number; /** The way it runs, on the map: right and down, together 1 long. */ dx: number; dy: number; h: number; t: number; /** 0 to 1, where in its life it starts. */ phase: number }

/** Points between crests at a whole or half zoom. */
const GAP = 26;
/** Crests to each side of the view's middle, at most. */
const REACH = 36;
/** How far a crest strays from its place on the lattice, in gaps. */
const STRAY = 0.45;

/** Half the length of a crest (points): longer waves are drawn longer. */
export const crestLength = (t: number): number => 3.5 + Math.min(t, 4) + Math.max(0, t - 4) * 0.55;

const mix = (i: number, j: number, k: number): number => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43_758.5453; return s - Math.floor(s); };

/** `waves` gives a place's waves, null on land; `box`: west, north, east, south in Web Mercator. */
export function crestsOver(box: readonly [number, number, number, number], zoom: number, waves: (x: number, y: number) => { h: number; t: number; e: number; n: number } | null): Crest[] {
  const level = Math.floor(zoom * 2) / 2, gap = GAP / (512 * 2 ** level), px = 1 / (512 * 2 ** zoom), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, out: Crest[] = [];
  const i0 = Math.floor(Math.max(box[0], cx - REACH * gap) / gap), i1 = Math.ceil(Math.min(box[2], cx + REACH * gap) / gap);
  const j0 = Math.max(0, Math.floor(Math.max(box[1], cy - REACH * gap) / gap)), j1 = Math.ceil(Math.min(box[3], cy + REACH * gap) / gap);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = (i + (mix(i, j, level) - 0.5) * 2 * STRAY) * gap, y = (j + (mix(i, j, level + 50) - 0.5) * 2 * STRAY) * gap, w = waves(x, y);
    if (!w) continue;
    const long = Math.hypot(w.e, w.n);
    if (!(long > 1e-3) || !(w.h > 0.02)) continue;
    const dx = w.e / long, dy = -w.n / long, half = crestLength(w.t) * px;
    // Both ends on the water, or a crest would run over the shore.
    if (!waves(x - dy * half, y + dx * half) || !waves(x + dy * half, y - dx * half)) continue;
    out.push({ x, y, dx, dy, h: w.h, t: w.t, phase: mix(i, j, level + 99) });
  }
  return out;
}
