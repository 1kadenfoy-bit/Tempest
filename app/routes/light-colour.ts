// Sun or shade on a trip's page (Routes), named and coloured as on the Sun
// layer's own card: full sun, partial shade in forest, full shade behind a
// mountain or a building. Null is the chart's quiet fill, for the night.
import { UV_STOPS } from '../../core/sun/uv';
import type { Light } from '../../core/sun/shade';
import { css } from '../shell/dom';

export const LIGHT_NAME: Record<Light, string> = { sun: 'Full sun', trees: 'Partial shade', mountain: 'Full shade', building: 'Full shade', down: 'Sun down' };
/** The kinds the key under the chart names. */
export const LIGHT_KEY: readonly Light[] = ['sun', 'trees', 'mountain', 'down'];
const SUN = UV_STOPS[2]!.color;
const PARTIAL = `rgba(${[1, 3, 5].map((i) => parseInt(SUN.slice(i, i + 2), 16)).join(',')},0.55)`;

export const lightColour = (l: Light): string | null =>
  (l === 'down' ? null : l === 'sun' ? SUN : l === 'trees' ? PARTIAL : css('--ink-3'));
