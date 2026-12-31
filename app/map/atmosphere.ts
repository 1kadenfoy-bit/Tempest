// The sky and haze behind the leaning map (Maps section), with distant land fading into
// the haze. On its own it follows the app's look: pale on light, deep blue on dark. With
// the map's day and night switched on it follows the sun: a blue sky and pale horizon by
// day, a warm horizon at sunset, deep blue at night. MapLibre's own sky and fog draw it.
// The same for every ground choice. The hues are proposals.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Theme } from '../theme/tokens';
import { mix } from './style-mix';
import { tuning } from './tuning';

interface Look { sky: string; horizon: string; fog: string; blend: number }
interface Stop extends Look { alt: number }

/** With no sun to follow: quiet enough for the white and dark cards over it, and near the ground's own light. */
const PLAIN: Record<Theme, Look> = {
  light: { sky: '#DCE7F1', horizon: '#EEF3F8', fog: '#E8EFF6', blend: 1 },
  dark: { sky: '#0E1B26', horizon: '#2A3B4A', fog: '#1C2A36', blend: 0.4 },
};

// Sun height in degrees, low to high.
const STOPS: Stop[] = [
  { alt: -14, sky: '#070B1A', horizon: '#141C38', fog: '#0E1530', blend: 0.3 },
  { alt: -4, sky: '#2B3978', horizon: '#8A6E9A', fog: '#5E5280', blend: 0.6 },
  { alt: 3, sky: '#6E8ED2', horizon: '#F2B08A', fog: '#D9A98F', blend: 0.9 },
  { alt: 16, sky: '#5E9FE6', horizon: '#D3E6F6', fog: '#CFE2F2', blend: 1 },
];

const paint = (l: Look) => ({ 'sky-color': l.sky, 'horizon-color': l.horizon, 'fog-color': l.fog, 'atmosphere-blend': l.blend });

/** The sky for a sun height (null: no sun to follow, the app's own look). */
export function skyFor(altitude: number | null, theme: Theme): { 'sky-color': string; 'horizon-color': string; 'fog-color': string; 'atmosphere-blend': number } {
  if (altitude === null) return paint(PLAIN[theme]);
  const alt = altitude;
  const lo = STOPS.filter((s) => s.alt <= alt).at(-1) ?? STOPS[0]!;
  const hi = STOPS.find((s) => s.alt >= alt) ?? STOPS.at(-1)!;
  const t = hi.alt === lo.alt ? 0 : (alt - lo.alt) / (hi.alt - lo.alt);
  return paint({ sky: mix(lo.sky, hi.sky, t), horizon: mix(lo.horizon, hi.horizon, t), fog: mix(lo.fog, hi.fog, t), blend: lo.blend + (hi.blend - lo.blend) * t });
}

let last = '';

/** The haze as the ground is drawn with it: its colours (nearer, and at the horizon), and how far to the end of the ground each begins, 0 to 1. */
export interface Haze { near: string; far: string; from: number; farFrom: number }
let haze: Haze = { near: PLAIN.light.fog, far: PLAIN.light.horizon, from: 1, farFrom: 1 };
/** For what stands on the ground and is not drawn by MapLibre. */
export const hazeNow = (): Haze => haze;

/** Sets the map's sky for the sun's height (null for none) and the app's look. Cheap to call again: nothing changes unless the colours do. */
export function applySky(map: MapLibreMap, altitude: number | null, theme: Theme): void {
  // The haze setting (0 to 1) thickens the fog on the ground and at the horizon.
  const thick = tuning.get().haze;
  const sky = { ...skyFor(altitude, theme), 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.2 + 0.8 * thick, 'fog-ground-blend': 0.8 * thick };
  const key = JSON.stringify(sky);
  if (key === last) return;
  last = key;
  haze = { near: sky['fog-color'], far: sky['horizon-color'], from: sky['fog-ground-blend'], farFrom: sky['horizon-fog-blend'] };
  map.setSky(sky);
}
