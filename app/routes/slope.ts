// Colours for the route's slope on the elevation graph (Kaden, Dec 13 2026:
// "more red the steeper it gets"). Gentle ground keeps the graph's plain fill;
// from 10 % it warms through yellow and orange to red at 40 % and steeper. The
// colours are the warm ends of the data ramps in design/tokens.json (wind and
// temperature), so no new colour is typed by hand; a slope ramp of its own in
// the tokens is Kaden's call.
import tokens from '../../design/tokens.json';
import type { Theme } from '../theme/tokens';

/** Grade (percent) at which the graph starts to colour, and each colour's grade. */
export const SLOPE_FROM = 10;
const STOPS: { at: number; dark: string; light: string }[] = [
  { at: 10, dark: tokens.data.wind.dark[3]!, light: tokens.data.wind.light[3]! },
  { at: 20, dark: tokens.data.temperature.dark[5]!, light: tokens.data.temperature.light[5]! },
  { at: 30, dark: tokens.data.wind.dark[4]!, light: tokens.data.wind.light[4]! },
  { at: 40, dark: tokens.data.wind.light[4]!, light: tokens.data.temperature.light[6]! },
];
export const SLOPE_STOPS = STOPS.map((s) => s.at);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** The colour for a grade, or null below SLOPE_FROM (the plain fill). Steps of 2.5 %, so runs of one colour can be drawn as one shape. */
export function slopeColour(grade: number, theme: Theme): string | null {
  if (grade < SLOPE_FROM) return null;
  const g = Math.min(STOPS[STOPS.length - 1]!.at, Math.round(grade / 2.5) * 2.5);
  let k = 0;
  while (k < STOPS.length - 2 && g > STOPS[k + 1]!.at) k++;
  const a = STOPS[k]!, b = STOPS[k + 1]!;
  const u = Math.max(0, Math.min(1, (g - a.at) / (b.at - a.at)));
  const [r1, g1, b1] = rgb(a[theme]), [r2, g2, b2] = rgb(b[theme]);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * u);
  return `rgb(${mix(r1, r2)},${mix(g1, g2)},${mix(b1, b2)})`;
}

/** The app's theme now, as the root carries it. */
export const themeNow = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
