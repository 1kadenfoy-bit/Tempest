// The Tides layer's two scales (Kaden, Dec 26 2026: the look of the mockup).
// Height is measured from each place's own middle level (m): sand below it,
// teal above, so blue to violet stays free for waves. Flow is in knots.
import tokens from '../../design/tokens.json';
import { rampColor, type Ramp } from '../color/ramp';

const ramp = (x: { values: readonly number[]; colors: readonly string[] }): Ramp => ({
  valueStops: x.values.map((v, i) => [v, i / (x.values.length - 1)] as [number, number]),
  colors: [...x.colors],
});
export const HEIGHT = ramp(tokens.data.tide.height);
export const FLOW = ramp(tokens.data.tide.flow);

const css = (r: Ramp, v: number): string => { const [a, b, c] = rampColor(r, v); return `rgb(${a},${b},${c})`; };
/** The colour of a height above or below the middle level (m), and of a speed (knots). */
export const heightColour = (m: number): string => css(HEIGHT, m);
export const flowColour = (knots: number): string => css(FLOW, knots);
const gradient = (r: Ramp): string => `linear-gradient(90deg, ${r.colors.join(', ')})`;
export const heightGradient = (): string => gradient(HEIGHT);
export const flowGradient = (): string => gradient(FLOW);
