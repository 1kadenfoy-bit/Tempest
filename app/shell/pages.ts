// The app's pages: the map with a layer, Find and Trips. The plain Map layer's
// card opens Find and Trips (Kaden, Dec 25 2026: "Make the map layer in the
// weather layer do those jobs"), and their back button returns to the map.
// Place, time and an open trip are shared by all three.
import { $ } from '../state';

export type PageName = 'map' | 'find' | 'trips';

export function setupPages(show: (to: PageName, from: PageName) => void) {
  let now: PageName = 'map';
  const go = (to: PageName) => {
    const from = now;
    now = to;
    show(to, from);
  };
  $('open-find').addEventListener('click', () => go('find'));
  $('open-trips').addEventListener('click', () => go('trips'));
  return { go };
}
