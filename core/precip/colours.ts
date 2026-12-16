// Rain, mixed and snow colours (classic radar, Kaden's pick, Dec 15 2026), as
// smooth ramps (Kaden, Dec 15 2026: no steps). Shared by every layer that
// shows precipitation (Precipitation, Radar, the route charts) so they match.
import tokens from '../../design/tokens.json';
import { rampColor, type Ramp } from '../color/ramp';
import { PRECIP_CUTOFF, type PrecipType } from './type';

const p = tokens.data.precipitation;
export const PRECIP_TYPES: PrecipType[] = ['rain', 'mixed', 'snow'];

/** A type's ramp: its colours spread evenly over the value stops, blended between them. */
export function precipRamp(type: PrecipType): Ramp {
  const n = p[type].dark.length;
  return { valueStops: p.valueStops.map(([v], i) => [v!, i / (n - 1)] as [number, number]), colors: p[type].dark, cutoff: p.cutoff };
}

/** A type's colours as a smooth legend bar or swatch. */
export function precipGradient(type: PrecipType): string {
  return `linear-gradient(90deg, ${p[type].dark.join(', ')})`;
}

/** The colour of a rate (mm/h of water) for a type, as CSS. */
export function precipColour(type: PrecipType, rate: number): string {
  const [r, g, b] = rampColor(precipRamp(type), Math.max(PRECIP_CUTOFF, rate));
  return `rgb(${r},${g},${b})`;
}

/** Where the colours stop changing (mm/h). */
export const PRECIP_SATURATES = p.saturatesAt;
