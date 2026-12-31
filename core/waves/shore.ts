// What the shore does to the waves drawn close in: they slow and turn towards
// it as the bottom comes up, they bend round islands and points, and the
// water behind land lies calmer. Worked out once for a shore and the ways the
// waves go, so that drawing them costs no more. The sea's depth is not known
// here: the bottom is taken to rise evenly over the last few waves before the
// shore. Pure numbers; render/effects/sea-layer.ts draws them.

/** How much shorter and slower the waves are at the shore itself. */
const SLOWEST = 2.4;
/** The bottom is felt from about this many waves out. */
const FELT = 1.1;
/** Waves a lee shore needs behind it before the sea has its full height. */
const TO_FULL = 11;
/** The sea comes from this far to each side of its way (degrees), and how much of it does. */
const ASIDE = [-48, -32, -16, 0, 16, 32, 48], SHARE = [0.25, 0.55, 0.88, 1, 0.88, 0.55, 0.25];
/** The least that is left of the waves behind land. */
const LEAST = 0.07;
/** Rounds of the solver at most: a round carries the waves past one more bend. */
const ROUNDS = 5;
const NEVER = 1e9;

/** One of the sea's waves: its way (east and south, together 1 long) and the metres between its crests. */
export interface ShoreWave { e: number; s: number; long: number }
/** Four numbers a square: how much further the first and second wave have come than over open sea (m), and the share of their height that is left. */
export interface ShoreField { size: number; data: Float32Array }

/** The first time waves reach every square: from the squares already set, `slow` metres of open sea to a square. Changes `t`. */
function arrive(t: Float32Array, slow: Float32Array, wet: Uint8Array, n: number): void {
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false;
    for (let way = 0; way < 4; way++) {
      const right = way === 0 || way === 3, down = way < 2;
      for (let a = 0; a < n; a++) {
        const j = down ? a : n - 1 - a;
        for (let b = 0; b < n; b++) {
          const i = right ? b : n - 1 - b, k = j * n + i;
          if (!wet[k]) continue;
          const x = Math.min(i ? t[k - 1]! : NEVER, i < n - 1 ? t[k + 1]! : NEVER), y = Math.min(j ? t[k - n]! : NEVER, j < n - 1 ? t[k + n]! : NEVER), least = Math.min(x, y);
          if (least >= t[k]! || least === NEVER) continue;
          const f = slow[k]!, apart = Math.abs(x - y), got = apart >= f ? least + f : (x + y + Math.sqrt(2 * f * f - apart * apart)) / 2;
          if (got < t[k]! - f * 1e-3) { t[k] = got; moved = true; }
        }
      }
    }
    if (!moved) return;
  }
}

/** The open water behind every square, looking back along a way; `most` where nothing stands in it (squares). */
function openBehind(dx: number, dy: number, wet: Uint8Array, n: number, most: number): Float32Array {
  const out = new Float32Array(n * n), along = Math.abs(dx) >= Math.abs(dy), main = along ? dx : dy, slant = (along ? dy : dx) / Math.abs(main), step = 1 / Math.abs(main);
  const at = (a: number, b: number) => (along ? b * n + a : a * n + b);
  for (let l = 0; l < n; l++) {
    const a = main > 0 ? l : n - 1 - l, before = main > 0 ? a - 1 : a + 1;
    for (let b = 0; b < n; b++) {
      const k = at(a, b);
      if (!wet[k]) continue;
      const from = b - slant, low = Math.floor(from), part = from - low;
      if (l === 0 || low < 0 || low + 1 >= n) { out[k] = most; continue; }
      out[k] = Math.min(most, out[at(before, low)]! * (1 - part) + out[at(before, low + 1)]! * part + step);
    }
  }
  return out;
}

/** `wet`: 1 on water, `size` squares a side, the first in the north west; `cell`: metres a square. Null when there is no land to meet. */
export function shoreField(wet: Uint8Array, size: number, cell: number, waves: readonly ShoreWave[]): ShoreField | null {
  if (!waves.length || !wet.includes(0)) return null;
  const n = size, far = new Float32Array(n * n), even = new Float32Array(n * n).fill(cell), data = new Float32Array(n * n * 4);
  // Metres to the nearest land.
  for (let k = 0; k < far.length; k++) far[k] = wet[k] ? NEVER : 0;
  arrive(far, even, wet, n);
  waves.slice(0, 2).forEach((w, q) => {
    const slow = even.map((c, k) => c * (1 + (SLOWEST - 1) * Math.exp(-far[k]! / (FELT * w.long))));
    const open = (k: number) => (((k % n) + 0.5) * w.e + (Math.floor(k / n) + 0.5) * w.s) * cell, t = new Float32Array(n * n).fill(NEVER);
    // They come in over the sides of the picture that face them.
    for (let i = 0; i < n; i++) for (const [k, faces] of [[i * n, w.e > 0], [i * n + n - 1, w.e < 0], [i, w.s > 0], [(n - 1) * n + i, w.s < 0]] as const) if (faces && wet[k]) t[k] = open(k);
    arrive(t, slow, wet, n);
    // Water they cannot reach, as a lake: the wind makes them, from the shore it comes over.
    let shut = false;
    for (let k = 0; k < t.length; k++) if (wet[k] && t[k] === NEVER) { const i = (k % n) - Math.round(w.e), j = Math.floor(k / n) - Math.round(w.s); if (i < 0 || j < 0 || i >= n || j >= n || !wet[j * n + i]) { t[k] = open(k); shut = true; } }
    if (shut) arrive(t, slow, wet, n);
    const most = (TO_FULL * w.long) / cell, height = new Float32Array(n * n), all = SHARE.reduce((a, b) => a + b);
    ASIDE.forEach((deg, i) => {
      const a = (deg * Math.PI) / 180, behind = openBehind(w.e * Math.cos(a) - w.s * Math.sin(a), w.e * Math.sin(a) + w.s * Math.cos(a), wet, n, most);
      for (let k = 0; k < height.length; k++) height[k]! += (behind[k]! / most) * (SHARE[i]! / all);
    });
    for (let k = 0; k < t.length; k++) { data[k * 4 + q] = wet[k] && t[k]! < NEVER ? t[k]! - open(k) : 0; data[k * 4 + 2 + q] = wet[k] ? Math.max(LEAST, height[k]! ** 0.75) : 0; }
  });
  // A few squares onto the land, so that the last water is not mixed with nothing.
  const has = Uint8Array.from(wet);
  for (let pass = 0; pass < 3; pass++) {
    const next: number[] = [];
    for (let k = 0; k < has.length; k++) {
      if (has[k]) continue;
      const i = k % n, round = [i ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n].filter((m) => m >= 0 && m < has.length && has[m]);
      if (!round.length) continue;
      for (let c = 0; c < 4; c++) data[k * 4 + c] = round.reduce((sum, m) => sum + data[m * 4 + c]!, 0) / round.length;
      next.push(k);
    }
    for (const k of next) has[k] = 1;
  }
  return { size: n, data };
}
