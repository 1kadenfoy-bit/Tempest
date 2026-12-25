// The 3D wind streaks' look (Effects section): fixed values, settled with Kaden
// (docs/wishes/effects.md, rules 3, 7, 9 and 10). The wind itself
// (direction and speed) comes from the forecast; these only say how it is
// drawn and how much the hills and gusts shape it.
import type { WindShape } from './shape-wind';

export interface WindLook extends WindShape {
  /** Streaks on screen, at most: fewer where they would lie over each other. */
  count: number;
  /** Seconds of travel a streak spans in a light wind (its length). */
  trailSeconds: number;
  /** The length it nears in a strong wind, screen pixels. */
  longestPx: number;
  /** Line width, CSS pixels, at the middle of the view in a moderate wind. */
  widthPx: number;
  /** 0 to 1. */
  brightness: number;
  /** Movement speed: 1 is PX_PER_KMH. */
  speedScale: number;
}

/** The look (docs/wishes/effects.md, rules 3 and 10). */
export const WIND_LOOK: WindLook = { count: 450, trailSeconds: 1.8, longestPx: 55, widthPx: 1.6, brightness: 0.9, speedScale: 1, terrain: 0.2, gusty: 0.15, gust: 0.25, gustSize: 1 };

/**
 * Screen pixels a second for each km/h of wind, close in. Always in
 * proportion: a wind twice as strong moves twice as fast.
 */
export const PX_PER_KMH = 1.6;
/** From this zoom in, the streaks cross the screen at one pace. */
export const STEADY_FROM = 11;
/** Out here and beyond, where a streak spans whole mountain ranges, they go at FAR_PACE of it. */
const FAR_OUT = 4;
const FAR_PACE = 0.7;

/**
 * The streaks' pace on screen at this zoom, 1 being PX_PER_KMH (Kaden, Dec 24
 * 2026: the change with the zoom "shouldn't be super noticeable at close
 * zooms"). The same wind looks the same from zoom 11 in, and eases down a
 * little further out.
 */
export function paceAt(zoom: number): number {
  const t = Math.min(1, Math.max(0, (zoom - FAR_OUT) / (STEADY_FROM - FAR_OUT)));
  return FAR_PACE + (1 - FAR_PACE) * t * t * (3 - 2 * t);
}

/**
 * Metres above the ground the streaks fly, where one screen point covers
 * `metresPerPoint` of it: about the same small gap on screen at every zoom,
 * so they lie along the ground close in and are not buried by it far out.
 */
export function clearanceAt(metresPerPoint: number): number {
  return Math.min(400, Math.max(20, metresPerPoint * 8));
}
