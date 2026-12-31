// The Find page's filters (Routes), in a window that grows out of the pill: a
// name to look for, where to, how long and how much climb, or a
// route of your own. The window stays put while its answers change.
import { el } from '../shell/dom';
import { icons, type IconName } from '../shell/icons';
import { closePanel, openPanel } from '../shell/panel';
import { formatDistance, formatElevation } from '../../core/units/format';
import type { FoundName } from '../../core/routes/hike-files';
import { ACTIVITIES, clampRange, GAIN_SLIDER, isAny, LENGTH_SLIDER, type ActivityFilter, type Range, type Slider } from '../../core/routes/list';
import { button, KIND_ICON, methodButton } from './parts';
import type { FilterView, PageCalls } from './views';

export interface FilterCalls {
  query(text: string): void;
  activity(a: ActivityFilter): void;
  range(id: 'length' | 'gain', value: Range): void;
  reset(): void;
  open(hike: FoundName): void;
  draw(): void;
  method: PageCalls['method'];
  closed(): void;
}

/** A range in words: "Any length", "Up to 12 km", "4 km or more", "4 to 12 km". */
export function rangeText(r: Range, any: string, fmt: (m: number) => string): string {
  if (isAny(r)) return any;
  if (r[1] === Infinity) return `${fmt(r[0])} or more`;
  if (r[0] <= 0) return `Up to ${fmt(r[1])}`;
  return `${fmt(r[0])} to ${fmt(r[1])}`;
}

export const SLIDERS: { id: 'length' | 'gain'; title: string; any: string; slider: Slider; fmt: (m: number) => string }[] = [
  { id: 'length', title: 'Length', any: 'Any length', slider: LENGTH_SLIDER, fmt: (m) => formatDistance(m / 1000) },
  { id: 'gain', title: 'Climb', any: 'Any climb', slider: GAIN_SLIDER, fmt: (m) => formatElevation(m) },
];
const ACTIVITY_ICON: Record<ActivityFilter, IconName> = { any: 'tabFind', peak: 'mapPeaks', lake: 'lake', falls: 'falls', view: 'view', camp: 'tent' };

/**
 * A two-sided slider (Kaden, Dec 13): two range inputs on one track, each end
 * kept from passing the other. While a thumb moves, only its words and the
 * track change here; the hikes are counted again when it is let go.
 */
function rangeSlider(s: (typeof SLIDERS)[number], value: Range, onDone: (r: Range) => void): { box: HTMLElement; set: (r: Range) => void } {
  const box = el('div', 'route-range');
  const words = el('span', 'route-range-text');
  const head = el('div', 'route-range-head');
  head.append(el('h3', 'group-title', s.title), words);
  const track = el('div', 'route-range-track');
  const fill = el('div', 'route-range-fill');
  const input = (label: string) => {
    const i = el('input', 'route-range-input');
    i.type = 'range';
    i.min = '0';
    i.max = String(s.slider.max);
    i.step = String(s.slider.step);
    i.setAttribute('aria-label', label);
    return i;
  };
  const lo = input(`${s.title}, from`), hi = input(`${s.title}, to`);
  const now = (): Range => clampRange(Number(lo.value), Number(hi.value), s.slider);
  const show = () => {
    // Each end stops at the other.
    if (Number(lo.value) > Number(hi.value)) { if (document.activeElement === hi) hi.value = lo.value; else lo.value = hi.value; }
    const r = now();
    words.textContent = rangeText(r, s.any, s.fmt);
    const a = (Number(lo.value) / s.slider.max) * 100, b = (Number(hi.value) / s.slider.max) * 100;
    fill.style.left = `${a}%`;
    fill.style.width = `${b - a}%`;
    lo.setAttribute('aria-valuetext', r[0] ? s.fmt(r[0]) : '0');
    hi.setAttribute('aria-valuetext', r[1] === Infinity ? 'no limit' : s.fmt(r[1]));
  };
  const set = (r: Range) => { lo.value = String(r[0]); hi.value = String(Math.min(r[1], s.slider.max)); show(); };
  for (const i of [lo, hi]) {
    i.addEventListener('input', show);
    i.addEventListener('change', () => onDone(now()));
  }
  set(value);
  track.append(fill, lo, hi);
  box.append(head, track);
  return { box, set };
}

export interface FilterWindow { update(v: FilterView): void }

/** Opens the window from the pill; the caller hands it each new answer. */
export function openFilters(origin: HTMLElement, shape: HTMLElement, v: FilterView, calls: FilterCalls): FilterWindow {
  const body = el('div', 'panel-groups find-window');

  const search = el('input', 'search-field route-search-input');
  search.type = 'search';
  search.placeholder = 'Name of a hike, lake or peak';
  search.setAttribute('aria-label', 'Search all hikes');
  search.enterKeyHint = 'search';
  search.value = v.query;
  search.addEventListener('input', () => calls.query(search.value));

  const found = el('div', 'row-card trip-list find-found');
  const tiles = el('div', 'find-tiles');
  tiles.setAttribute('role', 'radiogroup');
  tiles.setAttribute('aria-label', 'Where to');
  const what = el('section', 'group');
  what.append(el('h3', 'group-title', 'Where to'), tiles);
  const sliders = SLIDERS.map((s) => ({ s, ...rangeSlider(s, v[s.id], (r) => calls.range(s.id, r)) }));
  const own = button('icon-row', '', () => { closePanel(); calls.draw(); }, 'Draw a route');
  own.innerHTML = `<span class="icon-row-icon">${icons.pencil}</span><span class="icon-row-text"><span class="icon-row-title">Draw your own</span><span class="icon-row-note">Tap along the trails, or straight across</span></span>`;
  const ownCard = el('div', 'row-card');
  ownCard.append(own);
  const show = button('find-show', v.show, () => closePanel());
  const foot = el('div', 'find-foot');
  const reset = button('link-button', 'Clear filters', () => calls.reset());
  const how = methodButton(calls);
  foot.append(reset, how);
  const credit = el('p', 'panel-note', 'Hikes all over Canada and the US, from OpenStreetMap and in Canada the trails that Parks Canada, Sépaq and the provinces publish.');
  const filters = [what, ...sliders.map((x) => x.box), show, ownCard];
  body.append(search, found, ...filters, foot, credit);

  const update = (now: FilterView) => {
    const typed = now.typed;
    found.hidden = !typed;
    for (const f of filters) f.hidden = typed;
    if (typed) {
      const none = now.failed ? 'The names could not be read. Try again with a connection.' : now.found ? 'No hike has that name. Try another, or draw your own.' : 'Looking…';
      found.replaceChildren(...(now.found ?? []).map((h) => {
        const b = button('trip-row route-item', '', () => { closePanel(); calls.open(h); });
        b.dataset.id = String(h.id);
        const text = el('span', 'route-item-text'), icon = el('span', 'icon-row-icon');
        icon.innerHTML = icons[KIND_ICON[h.kind]];
        text.append(el('span', 'route-item-name', h.from ? `${h.name} ${h.from}` : h.name), el('span', 'route-item-line', [formatDistance(h.trip / 1000), h.where].filter(Boolean).join(', ')));
        b.append(icon, text);
        return b;
      }), ...(now.found?.length ? [] : [el('p', 'route-hint', none)]));
    }
    tiles.replaceChildren(...ACTIVITIES.map(([id, label]) => {
      const t = button('find-tile', '', () => calls.activity(id));
      t.innerHTML = icons[ACTIVITY_ICON[id]];
      t.append(el('span', '', label));
      t.setAttribute('role', 'radio');
      t.setAttribute('aria-checked', String(now.activity === id));
      return t;
    }));
    for (const x of sliders) if (!x.box.contains(document.activeElement)) x.set(now[x.s.id]);
    show.textContent = now.show;
    reset.hidden = typed || (now.activity === 'any' && isAny(now.length) && isAny(now.gain));
  };
  update(v);
  openPanel({ origin, shape, title: 'Find a trip', caption: '', body, onClose: () => calls.closed() });
  return { update };
}
