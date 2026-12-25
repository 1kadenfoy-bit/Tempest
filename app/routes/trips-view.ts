// The Trips page (Routes): the next trip as a big picture, the other saved
// hikes and the ones done, each opening its page, and the backup of both.
import { el } from '../shell/dom';
import { button, chip, methodButton, picture, section } from './parts';
import type { PageCalls, TripRow, TripsView } from './views';

/** The big picture's size: the page's width on a phone, a little sharper than it needs to be on wider ones. */
const HERO = [366, 214] as const;
const SMALL = [66, 54] as const;

function row(t: TripRow, calls: PageCalls): HTMLElement {
  const b = button('trip-row route-item', '', () => calls.open(t.id));
  b.dataset.id = String(t.id);
  const text = el('span', 'route-item-text');
  text.append(el('span', 'route-item-name', t.name), el('span', 'route-item-line', t.numbers));
  b.append(picture(t, ...SMALL), text);
  if (t.day) b.append(el('span', 'trip-row-day', t.day));
  return b;
}

const listOf = (rows: readonly TripRow[], calls: PageCalls) => { const c = el('div', 'row-card trip-list'); c.append(...rows.map((r) => row(r, calls))); return c; };

function backup(v: TripsView, calls: PageCalls): HTMLElement {
  const pick = el('input', 'route-file');
  pick.type = 'file';
  pick.accept = '.json,application/json';
  pick.setAttribute('aria-label', 'Backup file');
  pick.hidden = true;
  pick.addEventListener('change', () => { const f = pick.files?.[0]; if (f) calls.restore(f); });
  const restore = button('route-action', 'Restore', () => pick.click());
  const make = button('route-action', 'Back up', () => calls.backup());
  restore.disabled = make.disabled = v.busy;
  const acts = el('div', 'route-actions');
  acts.append(restore, ...(v.any ? [make] : []), pick);
  const card = el('div', 'card');
  card.append(el('p', 'route-note', v.backup), acts);
  return section('Backup', '', card);
}

export function drawTrips(box: HTMLElement, more: HTMLElement, v: TripsView, calls: PageCalls): void {
  box.replaceChildren(el('h1', 'page-title', 'Your trips'));
  if (v.message) {
    const said = el('div', 'route-said');
    said.setAttribute('role', 'status');
    said.append(el('span', '', v.message));
    if (v.canUndo) said.append(button('secondary-button', 'Undo', () => calls.undoRemove()));
    box.append(said);
  }
  if (v.next) {
    const n = v.next;
    const hero = button('trip-hero route-item', '', () => calls.open(n.id));
    hero.dataset.id = String(n.id);
    const words = el('span', 'trip-hero-words');
    words.append(el('span', 'trip-hero-when', n.when), el('span', 'route-item-name', n.name), el('span', 'route-item-line', n.numbers));
    if (n.weather.length) { const chips = el('span', 'trip-hero-chips'); chips.append(...n.weather.map((w) => chip(w))); words.append(chips); }
    hero.append(picture(n, ...HERO), words);
    box.append(hero);
  } else {
    const none = el('div', 'card route-none');
    none.append(el('p', 'route-hint', v.state || (v.done.length ? 'No trip saved for later.' : 'Nothing here yet. Save a hike in Find and it waits here with its weather.')));
    if (!v.state) none.append(button('primary-button', 'Find a hike', () => calls.findTab()));
    box.append(none);
  }
  more.replaceChildren(
    ...(v.saved.length ? [section('Saved', '', listOf(v.saved, calls))] : []),
    ...(v.done.length ? [section('Completed', '', listOf(v.done, calls))] : []),
    backup(v, calls), methodButton(calls),
  );
}
