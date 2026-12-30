// The Waves layer's scale (Kaden, Dec 26 2026: the look of the mockup): the
// height of the waves in metres, blue green through blue and violet to pink. A bar's
// part made by the wind here is the same colour, paler.
import tokens from '../../design/tokens.json';
import { rampColor, type Ramp } from '../color/ramp';

const T = tokens.data.waves.height;
export const WAVES: Ramp = { valueStops: T.values.map((v, i) => [v, i / (T.values.length - 1)] as [number, number]), colors: [...T.colors] };

/** How much of the way to white the wind waves' part goes. */
const PALER = 0.58;

export const waveRgb = (m: number): [number, number, number] => { const [a, b, c] = rampColor(WAVES, Math.max(0, m)); return [a, b, c]; };
export const waveColour = (m: number): string => `rgb(${waveRgb(m).join(',')})`;
export const paleWaveColour = (m: number): string => `rgb(${waveRgb(m).map((x) => Math.round(x + (255 - x) * PALER)).join(',')})`;
export const waveGradient = (): string => `linear-gradient(90deg, ${WAVES.colors.join(', ')})`;
/** Where a height stands along the scale, 0 to 1. */
export const wavePlace = (m: number): number => WAVES.valueStops.find(([v]) => v === m)?.[1] ?? 0;
