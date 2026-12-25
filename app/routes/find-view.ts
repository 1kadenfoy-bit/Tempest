// The Find page's card (Routes): the hike picked on the map as a picture card,
// and, pulled up, the others in view as the same cards, closest first. The
// filters are in a window of their own (filter-window.ts), opened from the pill.
import { el } from '../shell/dom';
import { mapTheme } from '../map/map-theme';
import { button, hikeCard, methodButton } from './parts';
import type { FindView, HikeCard, HikeId, PageCalls } from './views';

/** The cards on the page, each kept while what it says is the same: a card swapped under a finger loses its tap. */
let cards = new Map<HikeId, { says: string; card: HTMLElement }>();

const saysOf = (h: HikeCard) => JSON.stringify([h.name, h.meta, h.numbers, h.saved, h.line.length, document.documentElement.dataset.theme, mapTheme()]);

/** Puts these in the box, touching it only where it holds something else. */
function put(box: HTMLElement, parts: readonly HTMLElement[]): void {
  parts.forEach((p, i) => { if (box.children[i] !== p) box.insertBefore(p, box.children[i] ?? null); });
  while (box.children.length > parts.length) box.lastElementChild!.remove();
}

let how: HTMLElement | null = null;

export function drawFind(box: HTMLElement, more: HTMLElement, v: FindView, calls: PageCalls): void {
  const first = v.hikes.find((h) => h.id === v.chosen) ?? v.hikes[0];
  if (!first) {
    const none = el('div', 'route-none');
    none.append(el('p', 'route-hint', v.empty || v.count), button('secondary-button', 'Draw a route', () => calls.draw()));
    box.replaceChildren(none);
    more.replaceChildren();
    return;
  }
  const next: typeof cards = new Map();
  for (const h of v.hikes) {
    const says = saysOf(h), have = cards.get(h.id);
    next.set(h.id, have?.says === says ? have : { says, card: hikeCard(h, calls) });
  }
  cards = next;
  how ??= methodButton(calls);
  put(box, [cards.get(first.id)!.card]);
  put(more, [...v.hikes.filter((h) => h !== first).map((h) => cards.get(h.id)!.card), how]);
}
