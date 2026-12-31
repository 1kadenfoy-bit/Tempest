// How calm the map's animations are, to save the phone's battery (Kaden's item
// 18, Dec 31 2026). Each picture of the wind or the waves redraws the whole 3D
// map, and nothing else on the map draws while it is left alone. To go back:
// `windMs: SMOOTH_MS` for the wind's 60 pictures a second, `underCards: false`
// for animations that go on behind cards and windows.
import { SLOW_MS, restMotion } from '../../render/effects/frame-timer';

export const CALM = {
  /** Between two pictures of the wind: 30 a second, as the waves have. */
  windMs: SLOW_MS,
  /** Wind and waves stand still while the card is pulled up or a window is open. */
  underCards: true,
};

/** The card or window is fully there first: its own movement takes this long (ms). */
const ARRIVES_MS = 350;

/** The card pulled up over the map (not while a finger moves it), or a window with its dimmed map. */
const covered = () => (document.body.dataset.sheet === 'up' && !('sheetDragging' in document.body.dataset)) || document.querySelector('body > .scrim') !== null;

export function restUnderCards(): void {
  if (!CALM.underCards) return;
  let timer = 0;
  const look = () => {
    clearTimeout(timer);
    if (covered()) timer = window.setTimeout(() => restMotion(covered()), ARRIVES_MS);
    else restMotion(false);
  };
  // Windows are put straight into the body (app/shell/panel.ts).
  new MutationObserver(look).observe(document.body, { childList: true, attributes: true, attributeFilter: ['data-sheet', 'data-sheet-dragging'] });
  look();
}
