// A made-up wind for judging the look of the particles on their own: one
// steady wind from a chosen direction, bent by the terrain. In the app the
// forecast's own wind takes the steady wind's place, with the same terrain,
// patchiness and gusts laid over it (`shapeWind`, app/effects/shape-wind.ts).
import type { WindFn } from '../../render/effects/particles';
import type { HeightGrid } from '../../render/effects/height-grid';
import { shapeWind, type WindClock, type WindShape } from '../effects/shape-wind';

export interface SyntheticWind extends WindShape {
  /** Direction the wind blows FROM, degrees clockwise from north (meteorological). */
  fromDeg: number;
  speedKmh: number;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassName = (deg: number) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]!;

export function syntheticWind(p: () => SyntheticWind, grid: HeightGrid, metresPerUnit: () => number, clock: WindClock): WindFn {
  const steady: WindFn = (_x, _y, out) => {
    const { fromDeg, speedKmh } = p();
    const rad = (fromDeg * Math.PI) / 180;
    out[0] = -speedKmh * Math.sin(rad); out[1] = -speedKmh * Math.cos(rad);
  };
  return shapeWind(steady, p, grid, metresPerUnit, clock);
}
