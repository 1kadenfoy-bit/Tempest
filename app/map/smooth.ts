/** A smooth step from 0 to 1 as t goes from 0 to 1 (flat at both ends): for the sun's, water's and shadows' fades. */
export const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
