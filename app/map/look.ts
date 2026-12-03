// The look of the map's lighting (Maps section), after Sebastian Lague's game
// Geographical Adventures: a soft warm sun on the lit slopes, cool blue-violet in
// the shadows (never grey), a second light straight overhead so flat ground still
// shows relief, and a faint contrast lift on the satellite picture. It is the same
// for Terrain and Satellite; only the ground colours differ.
//
// All the hues here are proposals for Kaden to judge on his phone, not tokens.
import type { Theme } from '../theme/tokens';
import { tuning } from './tuning';
import { greyMapOn, greyOf } from './grey-map';

/** The hillshade's strength with the fixed light (the sun toggle off). */
export const PLAIN_RELIEF = 0.5;
/** And with the real sun. */
export const SUN_RELIEF = 0.55;
/** Lowest light height given to the sun light, so low sun still shows relief instead of going black. */
const MIN_LIGHT = 14;
/** The overhead light's height: nearly straight down, so only steep slopes darken (the game's "up-facing" term). */
const OVERHEAD = 80;

const SHADOW = { dark: 'rgba(58, 74, 130, 0.3)', light: 'rgba(76, 90, 150, 0.22)' };
const SHADOW_SOFT = { dark: 'rgba(58, 74, 130, 0.07)', light: 'rgba(76, 90, 150, 0.05)' };
const WARM = { dark: 'rgba(255, 230, 190, 0.18)', light: 'rgba(255, 240, 210, 0.3)' };
const OVERHEAD_LIGHT = 'rgba(255, 255, 255, 0.04)';
/**
 * The relief's shadows on the grey map (rule 24: "the relief shading stays, in grey").
 * The blue-violet shadows show relief mostly by their hue on the dark theme; taken to
 * their own grey they would vanish there, so the grey map's shadows are a see-through
 * black instead. Proposals for Kaden to judge.
 */
const GREY_SHADOW = { dark: 'rgba(0, 0, 0, 0.34)', light: 'rgba(0, 0, 0, 0.2)' };
const GREY_SHADOW_SOFT = { dark: 'rgba(0, 0, 0, 0.08)', light: 'rgba(0, 0, 0, 0.05)' };

export type Paint = Record<string, unknown>;

/** The same rgba colour with its opacity scaled (clamped to 0..1). */
function scaleAlpha(rgba: string, k: number): string {
  const m = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(rgba);
  return m ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Math.min(1, Math.max(0, Number(m[4]) * k)).toFixed(3)})` : rgba;
}

/** The shadow and light colours: the game's tints, or grey ones on the grey map. */
function shades(theme: Theme, grey: boolean) {
  return grey
    ? { shadow: GREY_SHADOW[theme], soft: GREY_SHADOW_SOFT[theme], warm: greyOf(WARM[theme]) }
    : { shadow: SHADOW[theme], soft: SHADOW_SOFT[theme], warm: WARM[theme] };
}

/** The hillshade with the fixed light from the north-west: the look when the sun is off, and at night. Grey on the grey map. */
export function plainHillshade(theme: Theme, grey = greyMapOn()): Paint {
  const c = shades(theme, grey);
  return {
    'hillshade-method': 'standard',
    'hillshade-exaggeration': Math.min(1, PLAIN_RELIEF * tuning.get().relief),
    'hillshade-illumination-direction': 335,
    'hillshade-illumination-anchor': 'viewport',
    'hillshade-shadow-color': scaleAlpha(c.shadow, tuning.get().tint),
    'hillshade-highlight-color': scaleAlpha(c.warm, tuning.get().tint),
  };
}

/** The hillshade lit by the real sun, plus a light from overhead. Grey on the grey map. */
export function sunHillshade(theme: Theme, azimuth: number, altitude: number, grey = greyMapOn()): Paint {
  const c = shades(theme, grey);
  return {
    'hillshade-method': 'multidirectional',
    'hillshade-exaggeration': Math.min(1, SUN_RELIEF * tuning.get().relief),
    'hillshade-illumination-anchor': 'map',
    'hillshade-illumination-direction': [azimuth, azimuth],
    'hillshade-illumination-altitude': [Math.max(MIN_LIGHT, Math.min(90, altitude)), OVERHEAD],
    'hillshade-shadow-color': [scaleAlpha(c.shadow, tuning.get().tint), scaleAlpha(c.soft, tuning.get().tint)],
    'hillshade-highlight-color': [scaleAlpha(c.warm, tuning.get().tint), OVERHEAD_LIGHT],
  };
}

/**
 * The satellite picture's colour: a little more contrast and life by day; at night dim and
 * nearly grey (`night` 0 to 1). On the grey map it has no colour at all.
 */
export function satelliteLook(night: number, grey = greyMapOn()): Paint {
  return {
    'raster-contrast': 0.12,
    'raster-brightness-min': 0.04,
    'raster-saturation': grey ? -1 : 0.05 - 0.75 * night,
    'raster-brightness-max': 0.95 - 0.5 * night,
  };
}
