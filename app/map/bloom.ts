// The bloom (Maps section, rule 23): a soft glow on bright things. It was part of
// the temporary Tune panel, which is gone (Kaden, Nov 27); the glow stays, at the
// strength settled in app/map/tuning.ts.
import { S } from '../state';
import { mapTheme } from './map-theme';
import { tuning } from './tuning';
import type { Theme } from '../theme/tokens';
import { onWeatherCover, weatherCover } from './map-layer';
import { stopwatch } from '../../core/perf/stopwatch';
import { MapGlow } from './glow';
import { paceFrames } from './frame-pace';
import { drawnByProcessor } from './three-d';

/**
 * How much of the bloom each theme takes. On the light theme nearly the whole map is
 * "bright", so a full bloom lays a white haze over everything and washes out the relief,
 * water and labels (rule 18): it keeps only a hint.
 */
const THEME_BLOOM: Record<Theme, number> = { dark: 1, light: 0.2 };

/**
 * Under a weather layer that colours the whole map, the light parts of its colours (near
 * 0 °C, light wind) would glow into a haze over everything: the bloom drops to this share.
 */
const UNDER_WEATHER = 0.35;

/** The bloom's strength for the settled tuning, a theme and how much of the map the weather colours (0 to 1). */
export function bloomStrength(bloom: number, theme: Theme, cover = 0): number {
  return bloom * THEME_BLOOM[theme] * (1 - (1 - UNDER_WEATHER) * cover);
}

let refresh: () => void = () => {};
/** Re-reads the theme (the app calls it when the theme changes). */
export function refreshBloom(): void { refresh(); }

/** MapLibre's own record of the GL state it set; internal, so read with care. */
type WithContext = { painter?: { context?: { setDirty?: () => void } } };

/**
 * The bloom: a small, blurred, brightened copy of the map laid over it with the screen
 * blend, so bright things glow. Drawn on the graphics chip right after each frame of the
 * map, into that same frame (app/map/glow.ts; Performance fix 1, Dec 11), so it always
 * matches the map exactly: a copy taken only a few times a second lagged behind a moving
 * map and showed as a fuzzy white pulse while panning. At rest nothing is drawn.
 * Before Dec 11 the frame was copied back to the processor into a 2D canvas filtered by
 * the browser, which made every frame wait for the graphics chip.
 */
export function setupBloom(): void {
  const map = S.map;
  const g = map.getCanvas().getContext('webgl2');
  if (!g) return;
  let glow: MapGlow | null = null;
  const strength = () => bloomStrength(tuning.get().bloom, mapTheme(), weatherCover());
  // `render` fires after each frame is drawn: the glow goes into that same frame.
  map.on('render', () => {
    const b = strength();
    if (b <= 0) return;
    const t0 = stopwatch.start();
    try {
      glow ??= new MapGlow(g);
      glow.draw(b, map.getPixelRatio());
    } catch (err) {
      console.error(err);
    } finally {
      // MapLibre keeps a record of the GL state it set, to skip setting it again: it is set afresh next frame.
      (map as unknown as WithContext).painter?.context?.setDirty?.();
    }
    stopwatch.stop('Frame: glow', t0);
  });
  // With the glow on the chip nothing makes the page wait for the drawing. Where the processor draws, frames are paced
  // instead (frame-pace.ts). Set up after the glow, so each frame's marker comes after its glow.
  if (drawnByProcessor()) paceFrames(map, g);
  const apply = () => map.triggerRepaint(); // one draw with the glow's new strength
  tuning.onChange(apply);
  onWeatherCover(apply);
  refresh = apply;
}
