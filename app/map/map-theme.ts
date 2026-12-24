// Whether the map is drawn light or dark (Maps section). It follows the app's look, but in
// the dark look the map is still the sunny one while it is day at the time you are looking
// at (Kaden, Dec 24 2026: "When it's daytime I'd still want this to be sunny."). The cards
// and buttons keep the app's own look (app/settings/app-settings.ts).
import { S } from '../state';
import type { Theme } from '../theme/tokens';
import { mapThemeAt } from './day-theme';

const NORTH_SHORE = { lng: -123.02, lat: 49.38 };

/** Where the sun is looked up: the middle of the map, or the last pin before there is one. */
const middle = (): { lng: number; lat: number } => S.map?.getCenter() ?? S.prefs?.lastPin ?? NORTH_SHORE;

/** Pages without the app's settings (the effects and phone test pages) use the dark look. */
const now = (): Theme => mapThemeAt(S.settings?.theme() ?? 'dark', S.cursor?.time ?? new Date(), middle());

let shown: Theme | null = null;

/** The map's look on screen now. */
export const mapTheme = (): Theme => (shown ??= now());

/** Looks again; true when the map's look changed. */
export function mapThemeChanged(): boolean {
  const next = now();
  if (next === mapTheme()) return false;
  shown = next;
  return true;
}
