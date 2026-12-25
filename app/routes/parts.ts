// The pieces the Find page, the Trips page and a trip's page are built from:
// buttons, choices, the picture card of a hike, a labelled field.
import { el } from '../shell/dom';
import { icons, type IconName } from '../shell/icons';
import { mapTheme } from '../map/map-theme';
import { pictureOf } from './picture';
import type { HikeKind } from '../../core/routes/hike-files';
import type { Shape } from '../../core/routes/route';
import type { HikeCard, PageCalls, ValueTag } from './views';
import { inkOn } from '../../core/color/ink';

export const SHAPE_LABEL: Record<Shape, string> = { loop: 'Loop', 'out-and-back': 'Out and back', 'one-way': 'One way' };

/** What a hike is, by where it goes. */
export const KIND_LABEL: Record<HikeKind, string> = {
  peak: 'Hike to a peak', lake: 'Hike to a lake', waterfall: 'Hike to a waterfall', glacier: 'Hike to a glacier', pass: 'Hike to a pass', hut: 'Hike to a hut',
  beach: 'Hike to a beach', sight: 'Hike to a sight', viewpoint: 'Hike to a viewpoint', camp: 'Hike to a camp', loop: 'Hike', trail: 'Hike',
};
export const KIND_ICON: Record<HikeKind, IconName> = {
  peak: 'mapPeaks', lake: 'lake', waterfall: 'falls', glacier: 'mapPeaks', pass: 'mapPeaks', hut: 'tent', beach: 'lake', sight: 'view', viewpoint: 'view', camp: 'tent', loop: 'hike', trail: 'hike',
};

export function button(cls: string, text: string, fn: (b: HTMLButtonElement) => void, label?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', () => fn(b));
  return b;
}

export function iconButton(cls: string, icon: IconName, label: string, fn: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = button(cls, '', fn, label);
  b.innerHTML = icons[icon];
  return b;
}

/** One of a few. */
export function choice<T extends string>(cls: string, label: string, options: readonly (readonly [T, string])[], now: T, pick: (v: T) => void): HTMLElement {
  const box = el('div', `segmented ${cls}`);
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  for (const [value, text] of options) {
    const b = button('route-pace', text, () => pick(value));
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(value === now));
    b.setAttribute('aria-pressed', String(value === now));
    box.append(b);
  }
  return box;
}

/** Holding a button down goes on doing it, a little faster than a finger taps. */
export function holds(b: HTMLButtonElement, fn: () => void): HTMLButtonElement {
  let timer = 0, held = false;
  const stop = () => { clearInterval(timer); clearTimeout(timer); timer = 0; };
  b.addEventListener('pointerdown', () => { held = false; timer = window.setTimeout(() => { held = true; timer = window.setInterval(fn, 140); }, 450); });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(e, stop);
  // iPhone offers a menu on a long press.
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  b.addEventListener('click', () => { if (!held) fn(); held = false; });
  return b;
}

/** A hike's mountain with its route on it, `width` by `height` points. */
export function picture(hike: Pick<HikeCard, 'line'>, width: number, height: number): HTMLElement {
  const box = el('span', 'hike-frame');
  box.append(pictureOf(hike.line, mapTheme(), width, height));
  return box;
}

const CARD_PICTURE = [118, 132] as const;

/** A hike's picture card: the picture, the name, its kind, its numbers, and the bookmark. A tap on it opens the hike. */
export function hikeCard(h: HikeCard, calls: PageCalls): HTMLElement {
  const card = el('div', 'route-item');
  card.dataset.id = String(h.id);
  const open = button('route-item-open', '', () => calls.open(h.id));
  const text = el('span', 'route-item-text');
  text.append(el('span', 'route-item-name', h.name), el('span', 'route-item-meta', h.meta), el('span', 'route-item-line', h.numbers));
  open.append(picture(h, ...CARD_PICTURE), text);
  const mark = iconButton('route-mark', 'bookmark', h.saved ? `Saved. Remove ${h.name} from your trips` : `Save ${h.name}`, () => calls.mark(h.id));
  mark.setAttribute('aria-pressed', String(h.saved));
  card.append(open, mark);
  return card;
}

/** A value on its layer's colour. */
export function chip(v: ValueTag, cls = ''): HTMLElement {
  const c = el('span', `value-chip ${cls}`.trim(), v.text);
  c.setAttribute('aria-label', `${v.label}: ${v.text}`);
  if (v.colour) {
    c.style.background = v.colour;
    c.style.color = `var(--on-${inkOn(v.colour) === 'dark' ? 'data' : 'fill'})`;
  }
  return c;
}

/** A labelled field. Its class tells the page a finger is typing, so it is not drawn again meanwhile. */
export function field(label: string, type: string, value: string, onChange: (v: string) => void): { row: HTMLElement; input: HTMLInputElement } {
  const row = el('label', 'route-field');
  const input = el('input', 'route-field-input');
  input.type = type;
  input.value = value;
  input.addEventListener('change', () => onChange(input.value));
  row.append(el('span', 'route-field-label', label), input);
  return { row, input };
}

/** A part of a page: its title, a few words at the right, and what it holds. */
export function section(title: string, aside: string, ...parts: HTMLElement[]): HTMLElement {
  const s = el('section', 'trip-part');
  const head = el('div', 'trip-part-head');
  head.append(el('h2', 'trip-part-title', title));
  if (aside) head.append(el('span', 'trip-part-aside', aside));
  s.append(head, ...parts);
  return s;
}

/** The page's last button: how its numbers are worked out. */
export const methodButton = (calls: Pick<PageCalls, 'method'>): HTMLElement => {
  const b = button('link-button how-button', '', (o) => calls.method(o));
  b.innerHTML = `${icons.info}<span>How it’s calculated</span>`;
  return b;
};
