// The automatic check (Kaden, Dec 31 2026: an "auto button" that "should test
// every feature and look for bugs as well as performance"): what it may spend,
// and how what it saw becomes fine, slow, a bug, or a source that did not
// answer. No UI: app/perf/check.ts runs it.

export type Verdict = 'bug' | 'source' | 'slow' | 'skipped' | 'fine';

export interface Finding { feature: string; verdict: Verdict; said: string[]; /** The number of its picture, when one was taken. */ picture?: number }

/** What one feature's look gave. */
export interface Seen {
  /** What did not work. */
  wrong: string[];
  /** Errors the page threw meanwhile. */
  errors: string[];
  /** Servers that failed meanwhile. */
  sources: string[];
  /** How long it took to be ready; null: not timed. */
  readyMs: number | null;
  fps: number | null;
  worstMs: number;
  interrupted: boolean;
}

/** Our picks: slower than this is called slow. */
export const SLOW = { readyMs: 3000, fps: 24, freezeMs: 500 };

/** The most forecast calls each check may spend, of the 4,500 an hour the app allows itself. */
export const MOST_CALLS = { quick: 1000, full: 2000 };
export type CheckKind = keyof typeof MOST_CALLS;

export function judge(feature: string, s: Seen): Finding {
  if (s.interrupted) return { feature, verdict: 'skipped', said: ['the screen was off or another app was up'] };
  const slow = [
    ...(s.readyMs !== null && s.readyMs > SLOW.readyMs ? [`ready after ${(s.readyMs / 1000).toFixed(1)} s`] : []),
    ...(s.fps !== null && s.fps < SLOW.fps ? [`${Math.round(s.fps)} pictures a second`] : []),
    ...(s.worstMs > SLOW.freezeMs ? [`stood still for ${(s.worstMs / 1000).toFixed(1)} s`] : []),
  ];
  const sources = s.sources.map((x) => `${x} did not answer`);
  if (s.errors.length) return { feature, verdict: 'bug', said: [...s.wrong, ...s.errors, ...sources, ...slow] };
  // Something missing while its server failed is the server's doing, not the app's.
  if (s.wrong.length) return { feature, verdict: sources.length ? 'source' : 'bug', said: [...s.wrong, ...sources, ...slow] };
  if (sources.length) return { feature, verdict: 'source', said: [...sources, ...slow] };
  return slow.length ? { feature, verdict: 'slow', said: slow } : { feature, verdict: 'fine', said: [] };
}

/** Words that are never meant to be read: a value that did not become one. */
export function badWords(text: string): string[] {
  return [...new Set(text.match(/\bNaN\b|\bundefined\b|\[object \w+\]|\bInfinity\b|\bInvalid Date\b/g) ?? [])];
}

/** A value no weather has, by layer and unit; null when it may be real or is not known here. */
export function impossible(layer: string, value: string, unit: string): string | null {
  const n = Number(value.replace('−', '-').replace(/[^\d.-]/g, ''));
  if (!/\d/.test(value) || Number.isNaN(n)) return null;
  const f = unit.includes('F'), mph = unit.includes('mph');
  const [low, high] = layer === 'temperature' ? (f ? [-95, 140] : [-70, 60]) : layer === 'wind' ? [0, mph ? 250 : 400] : [-Infinity, Infinity];
  return n < low! || n > high! ? `shows ${value} ${unit}`.trim() : null;
}

/** Whether a picture, as RGBA, is one flat colour: nothing was drawn. */
export function blank(rgba: ArrayLike<number>): boolean {
  let low = [255, 255, 255], high = [0, 0, 0];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    low = low.map((v, k) => Math.min(v, rgba[i + k]!));
    high = high.map((v, k) => Math.max(v, rgba[i + k]!));
  }
  return high.every((v, k) => v - low[k]! < 6);
}
