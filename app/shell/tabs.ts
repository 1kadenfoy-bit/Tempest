// The tab bar: Map, Find, Trips. Map shows a weather layer; Find and Trips are
// the pages of the layers of the map alone (their mapOnly trait). Place, time
// and an open trip are shared by all three.
import { $ } from '../state';

export type TabName = 'map' | 'find' | 'trips';

export function setupTabs(show: (to: TabName, from: TabName) => void) {
  let now: TabName = 'map';
  const buttons: [TabName, HTMLElement][] = [['map', $('tab-map')], ['find', $('tab-find')], ['trips', $('tab-trips')]];
  const go = (to: TabName) => {
    const from = now;
    now = to;
    for (const [name, b] of buttons) if (name === to) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    document.body.dataset.tab = to;
    show(to, from);
  };
  for (const [name, b] of buttons) b.addEventListener('click', () => go(name));
  document.body.dataset.tab = now;
  return { go, now: () => now };
}
