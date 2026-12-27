// The Rivers layer's two scales (Kaden, Dec 26 2026: the look of the mockup):
// where a river stands in its own record, 0 (its lowest day) to 10 (its
// highest), and how its flow changes over the next day (%).
import tokens from '../../design/tokens.json';
import { rampColor, type Ramp } from '../color/ramp';

const t = tokens.data.rivers;
const PLACE: Ramp = { valueStops: t.place.map((_, i) => [i, i / (t.place.length - 1)] as [number, number]), colors: [...t.place] };
const CHANGE: Ramp = { valueStops: t.change.values.map((v, i) => [v, i / (t.change.values.length - 1)] as [number, number]), colors: [...t.change.colors] };

const css = (r: Ramp, v: number): string => { const [a, b, c] = rampColor(r, v); return `rgb(${a},${b},${c})`; };
export const placeColour = (place: number): string => css(PLACE, place);
export const changeColour = (pct: number): string => css(CHANGE, pct);
/** For a gauge without a record. */
export const UNKNOWN = t.unknown;
const gradient = (colors: readonly string[]): string => `linear-gradient(90deg, ${colors.join(', ')})`;
export const placeGradient = (): string => gradient(t.place);
export const changeGradient = (): string => gradient(t.change.colors);
/** Each value with its colour, for the map's own blending. */
export const placeStops = (): [number, string][] => t.place.map((c, i) => [i, c]);
export const changeStops = (): [number, string][] => t.change.values.map((v, i) => [v, t.change.colors[i]!]);
/** Dark or light words on a colour of the scale. */
export function inkOn(ramp: 'place' | 'change', v: number): 'dark' | 'light' {
  const [r, g, b] = rampColor(ramp === 'place' ? PLACE : CHANGE, v);
  return r * 0.3 + g * 0.59 + b * 0.11 > 140 ? 'dark' : 'light';
}
