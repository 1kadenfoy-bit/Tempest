// Where the moving crests stand on the map: a loose, steady lattice over the
// view, so that they stay put while the map is dragged, each with the waves
// under it. Pure numbers, no UI.
export interface Crest { /** Web Mercator, 0 to 1. */ x: number; y: number; /** The way it runs, on the map: right and down, together 1 long. */ dx: number; dy: number; h: number; t: number; /** 0 to 1, where in its life it starts. */ phase: number; /** The share of its strength that is left near a shore: less behind land. */ left: number; /** The share of its run there is room for before land. */ room: number; /** The zoom its lattice belongs to. */ level: number; /** Its place on that lattice: the same crest the next time it is asked for. */ id: string }

/** Points between crests at a whole or half zoom. */
const GAP = 26;
/** Crests to each side of the view's middle, at most. */
const REACH = 36;
/** How far a crest strays from its place on the lattice, in gaps. */
const STRAY = 0.45;

/** Half the length of a crest (points): longer waves are drawn longer. */
export const crestLength = (t: number): number => 3.5 + Math.min(t, 4) + Math.max(0, t - 4) * 0.55;

/** Points round a crest that are looked at for land, and how far off (points): near one, it turns to the shore. */
const ROUND = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const), LOOK = 20;
/** How strongly a shore turns the crests to it, and how much of one that comes off the land is taken. */
const TURN = 1.1, LEE = 0.85;
/** How far a crest runs in its life (points); render/effects/wave-crests-layer.ts draws it so. */
export const crestRun = (t: number): number => 8 + t * 1.6;

const mix = (i: number, j: number, k: number): number => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43_758.5453; return s - Math.floor(s); };

/** The lattices drawn at a zoom: each half zoom has its own, and over the last part of it the next one fades in as this one goes, so no crest jumps under a pinch. */
export const CREST_FADE = 0.2;
export const levelsAt = (zoom: number): number[] => { const l = Math.floor(zoom * 2) / 2; return zoom > l + 0.5 - CREST_FADE ? [l, l + 0.5] : [l]; };

/** `waves` gives a place's waves, null on land; `wet`: whether a place is water; `box`: west, north, east, south in Web Mercator. */
export function crestsOver(box: readonly [number, number, number, number], zoom: number, waves: (x: number, y: number) => { h: number; t: number; e: number; n: number } | null, wet: (x: number, y: number) => boolean = (x, y) => waves(x, y) !== null): Crest[] {
  const px = 1 / (512 * 2 ** zoom), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, out: Crest[] = [];
  for (const level of levelsAt(zoom)) {
    const gap = GAP / (512 * 2 ** level);
    const i0 = Math.floor(Math.max(box[0], cx - REACH * gap) / gap), i1 = Math.ceil(Math.min(box[2], cx + REACH * gap) / gap);
    const j0 = Math.max(0, Math.floor(Math.max(box[1], cy - REACH * gap) / gap)), j1 = Math.ceil(Math.min(box[3], cy + REACH * gap) / gap);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + (mix(i, j, level) - 0.5) * 2 * STRAY) * gap, y = (j + (mix(i, j, level + 50) - 0.5) * 2 * STRAY) * gap, w = waves(x, y);
      if (!w) continue;
      const long = Math.hypot(w.e, w.n);
      if (!(long > 1e-3) || !(w.h > 0.02)) continue;
      // `waves` hands out one object again and again: its numbers are taken before the next question.
      const { h, t } = w, half = crestLength(t) * px;
      let dx = w.e / long, dy = -w.n / long, sx = 0, sy = 0, left = 1, room = 1;
      for (const [a, b] of ROUND) if (!wet(x + a * LOOK * px, y + b * LOOK * px)) { sx += a; sy += b; }
      const shore = Math.hypot(sx, sy);
      if (shore > 0.5) {
        const ahead = (dx * sx + dy * sy) / shore;
        // Running in, it turns to meet the shore; coming off the land, it is only starting.
        if (ahead > 0) { const k = TURN * Math.min(1, shore / 2), ex = dx + (sx / shore) * k, ey = dy + (sy / shore) * k, one = Math.hypot(ex, ey); dx = ex / one; dy = ey / one; }
        else left = 1 + ahead * LEE;
      }
      const run = (crestRun(t) / 2 + 2) * px;
      for (let k = 1; k <= 4 && room === 1; k++) if (!wet(x + (dx * run * k) / 4, y + (dy * run * k) / 4) || !wet(x - (dx * run * k) / 4, y - (dy * run * k) / 4)) room = (k - 1) / 4;
      if (!room) continue;
      // Both ends on the water, or a crest would run over the shore.
      if (!waves(x - dy * half, y + dx * half) || !waves(x + dy * half, y - dx * half)) continue;
      out.push({ x, y, dx, dy, h, t, phase: mix(i, j, level + 99), left, room, level, id: `${level} ${i} ${j}` });
    }
  }
  return out;
}
