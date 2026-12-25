// The Snow layer's colours: blue to violet for how deep it lies, blue
// for what is gained and orange for what is lost (Kaden, Dec 25 2026: the
// look of the mockup's second round). Values in cm.
import tokens from '../../design/tokens.json';

export type Steps = readonly (readonly [from: number, color: string])[];
const s = tokens.data.snow;
const steps = (x: { values: readonly number[]; colors: readonly string[] }): Steps => x.values.map((v, i) => [v, x.colors[i]!] as const);

export const DEPTH: Steps = steps(s.depth);
export const GAIN: Steps = steps(s.gain);
export const LOSS: Steps = steps(s.loss);
/** Snow that did not change. */
export const STILL: string = s.still;
