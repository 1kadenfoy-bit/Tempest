// The sea drawn in 3D close in: which waves make it up, and how much larger
// than life they are drawn (Kaden, Dec 26 2026: "Make the moves look like
// waves and have the relative size and direction and frequency as the
// forecast"). Pure numbers; render/effects/sea-layer.ts draws them.

/** Waves added together. */
export const PARTS = 14;
const G = 9.81;
/** Heights are drawn this many times life size, as the cornices. */
const LARGER = 4;
/** Short waves are drawn longer, at most so many times: on a lake they would be too small to see. */
const MOST_STRETCH = 30;
/** No steeper than this, height over length: a real wave breaks at about a seventh. */
const STEEPEST = 0.1;
/** Seas lower than this (m) are drawn flatter, so a calm lake looks calm beside a storm. */
const ROUGH = 0.6;

/** Round each forecast wave: how far off its way (degrees), how long against its period, and how high the others are. */
const SPREAD = [0, -13, 11, -25, 27, 6, -6], LONG = [1, 0.86, 1.13, 0.75, 0.9, 1.05, 0.66], SHARE = [1, 0.8, 0.72, 0.5, 0.45, 0.6, 0.4];

/** One forecast wave: height (m), period (s), and where it comes from (degrees). */
export interface DrawnTrain { h: number; t: number; from: number }
export interface DrawnSea {
  /** Four numbers a wave: turns per metre east and south (radians), height (m), turns per second (radians). */
  waves: Float32Array;
  /** Where each wave starts (radians). */
  starts: Float32Array;
  /** Which wave each one is: the same number is the same wave, whatever the zoom or the hour. */
  ids: Int32Array;
  /** Times life size, along and up. */
  stretch: number; larger: number;
  /** How many of them belong to the highest train; the rest to the second. */
  first: number;
  /** The highest train's own wave at the lengths drawn now: which of `waves` it is and how much of it shows, twice. Lines drawn along the waves follow it. */
  lead: readonly [number, number, number, number];
  /** How rough it looks: near 0 a calm lake, 1 from waves of about half a metre. */
  rough: number;
}

/** Metres between crests in deep water. */
export const wavelength = (period: number): number => (G * period * period) / (2 * Math.PI);

/**
 * The waves that make a sea: a few near each of its two highest trains, so no two crests are alike. `least`: metres
 * between crests that can still be seen. Waves too short for that are drawn 2, 4, 8... times longer: as the map goes
 * out, each length gives way to the next, so that none of them stretches or jumps under a pinch.
 */
export function drawnSea(trains: readonly DrawnTrain[], least: number): DrawnSea {
  const waves = new Float32Array(PARTS * 4), starts = new Float32Array(PARTS), ids = new Int32Array(PARTS);
  for (let i = 0; i < PARTS; i++) waves[i * 4] = 1e-3;
  const tr = trains.filter((q) => q.h > 0 && q.t > 0).sort((a, b) => b.h - a.h).slice(0, 2);
  if (!tr.length) return { waves, starts, ids, stretch: 1, larger: LARGER, first: PARTS, lead: [0, 0, 0, 0], rough: 0 };
  const height = Math.hypot(...tr.map((q) => q.h)), long = wavelength(tr[0]!.t), stretch = Math.min(MOST_STRETCH, Math.max(1, least / long));
  const rough = Math.min(1, height / ROUGH) ** 0.7, larger = Math.min(LARGER * stretch, (STEEPEST * rough * long * stretch) / height), each = PARTS / tr.length;
  const step = Math.floor(Math.log2(stretch)), on = (Math.log2(stretch) - step) * (Math.PI / 2), lengths = on > 0 ? [[step, Math.cos(on)], [step + 1, Math.sin(on)]] as const : [[step, 1]] as const;
  // Long waves keep closer to their way than short ones, whose crests are short too.
  tr.forEach((q, j) => {
    const spread = q.t > 8 ? 0.45 : 0.8;
    const kinds = Math.floor(each / lengths.length), share = Array.from({ length: kinds }, (_, i) => SHARE[i % 7]! * (i > 6 ? 0.55 : 1)), sum = Math.hypot(...share);
    lengths.forEach(([octave, there], m) => { for (let i = 0; i < kinds; i++) {
      const o = j * each + m * kinds + i, period = q.t * LONG[i % 7]! * (i > 6 ? 0.62 : 1), way = ((q.from + 180 + spread * SPREAD[i % 7]! * (i > 6 ? -1.3 : 1)) * Math.PI) / 180;
      const pace = (2 * Math.PI) / period, k = (pace * pace) / G / 2 ** octave;
      waves.set([Math.sin(way) * k, -Math.cos(way) * k, ((q.h / 4) * Math.SQRT2 * share[i]! * there) / sum, pace], o * 4);
      ids[o] = 1 + i + 16 * (octave + 16 * j);
      starts[o] = (ids[o]! * 2.39996 * 7) % (2 * Math.PI);
    } });
  });
  return { waves, starts, ids, stretch, larger, first: each, lead: [0, lengths[0]![1], lengths.length > 1 ? Math.floor(each / 2) : 0, lengths[1]?.[1] ?? 0], rough };
}

/** `data` blurred by about `radius` squares: three passes of a running mean each way. */
export function blurred(data: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const r = Math.max(1, Math.round(radius / 2)), span = 2 * r + 1, a = Float32Array.from(data), b = new Float32Array(a.length);
  const pass = (from: Float32Array, to: Float32Array, lines: number, length: number, line: number, step: number) => {
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => l * line + Math.min(length - 1, Math.max(0, i)) * step;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[at(i)]!;
      for (let i = 0; i < length; i++) { to[at(i)] = sum / span; sum += from[at(i + r + 1)]! - from[at(i - r)]!; }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, height, width, width, 1); pass(b, a, width, height, 1, width); }
  return Uint8Array.from(a, Math.round);
}
