// The levels a model without pressure levels is read at (HRDPS West): heights
// above its own ground, where it publishes its wind at 10, 40, 80 and 120 m.
// Given as levels like any other model's, the wind at the real ground then
// follows the one rule of core/wind/wind.ts: below the model's ground its 10 m
// wind, above it the wind higher up, and past the top level that level's own.

/** The heights above its ground the model publishes its wind at (m). */
export const WIND_AT = [10, 40, 80, 120] as const;

/**
 * Levels round the model's ground (m from it), as many as the app's pressure
 * levels (core/vocabulary.ts). The same steps from each cell's own ground, so a
 * level means the same thing in neighbouring cells and can be blended between them.
 */
export const GROUND_LEVELS: readonly number[] = [-1200, -800, -500, -250, -100, 0, 40, 80, 120, 300, 600, 1000, 1600, 2400];

/** Which of WIND_AT is the wind at a height `above` the model's ground: the highest one not above it. */
export function windLevel(above: number): number {
  let k = 0;
  while (k < WIND_AT.length - 1 && above >= WIND_AT[k + 1]!) k++;
  return k;
}

/**
 * Heights above sea level for one place over ground at `ground` metres: its
 * own ground and the heights of its winds, and the rest of `heights` round
 * them. As many as `heights`, going up.
 */
export function levelsOver(ground: number, heights: readonly number[]): number[] {
  const own = [ground, ...WIND_AT.slice(1).map((h) => ground + h)];
  const rest = heights.filter((h) => !own.includes(h));
  // The ones nearest the place's own make room for them; the lowest and the highest stay.
  while (rest.length + own.length > heights.length) {
    let out = 1;
    for (let k = 1; k < rest.length - 1; k++) if (Math.abs(rest[k]! - ground - 60) < Math.abs(rest[out]! - ground - 60)) out = k;
    rest.splice(out, 1);
  }
  return [...rest, ...own].sort((a, b) => a - b);
}
