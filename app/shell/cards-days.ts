// The Summary's cards (Kaden, Dec 31 2026: "Days, then layers"): seven days to
// choose from, and a tile for each layer about the one chosen. A day is tapped
// to move the time there (scrubber.ts reads `data-at`), a tile to open its
// layer (details.ts reads `data-layer`). While what a card says stays the same
// it is the same element, so a redraw never takes it from under a finger.
import type { Card } from '../../layers/contract';
import { CLOUD_COLORS } from '../../core/clouds/clouds';
import { inkOn } from '../../core/color/ink';
import tokens from '../../design/tokens.json';
import { el } from './dom';
import { icons, type IconName } from './icons';

type DaysCard = Extract<Card, { kind: 'days' }>;
type TilesCard = Extract<Card, { kind: 'day-tiles' }>;
type Sky = NonNullable<DaysCard['days'][number]['sky']>;

const SUN = tokens.data.layerChips.sun[0]!;
const CLOUD = 'M7 17.5a3.9 3.9 0 0 1-.4-7.8 5.4 5.4 0 0 1 10.4 1.1 3.4 3.4 0 0 1-.4 6.7z';
const MOON = 'M18.6 14.6A7.4 7.4 0 0 1 9.4 5.4a7.4 7.4 0 1 0 9.2 9.2z';
const RAYS = 'M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5';
const WORDS: Record<Sky, string> = { sun: 'clear', moon: 'clear', 'sun-cloud': 'some cloud', 'moon-cloud': 'some cloud', cloud: 'cloudy', rain: 'rain', mixed: 'rain and snow', snow: 'snow' };

/** The day's picture, `fall` in the day's own colour of rain or snow. */
function skyIcon(form: Sky, fall: string): string {
  const cloud = (dy: number, color: string) => `<path d="${CLOUD}" transform="translate(0 ${dy})" fill="${color}"/>`;
  const moon = (at = '') => `<path d="${MOON}" ${at} style="fill:var(--ink-3)"/>`;
  const drop = (x: number) => `<path d="M${x} 17.6 ${x - 1.1} 21" stroke="${fall}" stroke-width="2"/>`, flake = (x: number) => `<circle cx="${x}" cy="20" r="1.4" fill="${fall}"/>`;
  const body = form === 'sun' ? `<circle cx="12" cy="12" r="4.6" fill="${SUN}"/><path d="${RAYS}" stroke="${SUN}" stroke-width="1.9"/>`
    : form === 'moon' ? moon()
    : form === 'sun-cloud' ? `<circle cx="15.6" cy="7.6" r="3.9" fill="${SUN}"/>${cloud(1.5, CLOUD_COLORS.mid)}`
    : form === 'moon-cloud' ? moon('transform="translate(7.5 -1) scale(.7)"') + cloud(1.5, CLOUD_COLORS.mid)
    : form === 'cloud' ? cloud(0, CLOUD_COLORS.high)
    : cloud(-3, CLOUD_COLORS.high) + [8.4, 12.2, 16].map((x, k) => (form === 'rain' || (form === 'mixed' && k !== 1) ? drop(x) : flake(x))).join('');
  return `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
}

/** The same element for the same card. */
function kept<C>(build: (c: C) => HTMLElement): (c: C) => HTMLElement {
  let said = '', shown: HTMLElement | null = null;
  return (c) => {
    const now = JSON.stringify(c);
    if (!shown || now !== said) { shown = build(c); said = now; }
    return shown;
  };
}

export const renderDays = kept<DaysCard>((c) => {
  const row = el('div', 'days');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Days');
  for (const d of c.days) {
    const b = el('button', 'day');
    b.dataset.at = d.at.toISOString();
    b.setAttribute('aria-pressed', String(d.current));
    b.setAttribute('aria-label', `${d.name}: ${[d.until, d.sky && WORDS[d.sky], d.lo ? `${d.lo} to ${d.hi}` : 'no forecast', d.fall?.text].filter(Boolean).join(', ')}`);
    const sky = el('span', 'day-sky');
    if (d.sky) sky.innerHTML = skyIcon(d.sky, d.fall?.color || CLOUD_COLORS.high);
    else sky.textContent = d.until;
    const fall = el('span', 'day-fall', d.fall?.text ?? d.dry);
    if (d.fall?.color) { fall.style.setProperty('--at', d.fall.color); fall.dataset.ink = inkOn(d.fall.color); }
    b.append(el('span', 'day-weekday', d.name), sky, el('span', 'day-hi', d.hi), el('span', 'day-lo', d.lo), fall);
    row.append(b);
  }
  return row;
});

function disc(layer: string): HTMLElement {
  const d = el('span', 'day-disc');
  d.style.setProperty('--chip', `var(--layer-${layer}, var(--layer-neutral))`);
  d.innerHTML = icons[`layer-${layer}` as IconName] ?? '';
  return d;
}

function tile(layer: string, cls: string): HTMLButtonElement {
  const b = el('button', `day-tile ${cls}`);
  b.dataset.layer = layer;
  return b;
}

export const renderDayTiles = kept<TilesCard>((c) => {
  const grid = el('div', 'day-tiles');
  for (const t of c.tiles) {
    const b = tile(t.layer, 'day-tile-big'), head = el('span', 'day-tile-head'), line = el('span', 'day-tile-line'), value = el('span', 'day-tile-value', t.value), strip = el('span', 'day-strip');
    head.append(disc(t.layer), el('span', '', t.title));
    if (t.unit) value.append(' ', el('span', 'day-tile-unit', t.unit));
    line.append(value, el('span', 'day-tile-note', t.note));
    strip.setAttribute('aria-hidden', 'true');
    strip.append(...t.strip.map((x) => {
      const bar = el('span');
      bar.style.height = `${x.size * 100}%`;
      if (x.color) bar.style.background = x.color;
      bar.dataset.past = String(x.past);
      return bar;
    }));
    b.append(head, line, strip);
    grid.append(b);
  }
  // The first two small ones share the place beside the last tile with bars; the others stand side by side under them.
  const small = c.small.map((s) => {
    const b = tile(s.layer, 'day-tile-small'), words = el('span');
    words.append(el('span', 'day-small-title', s.title), el('span', 'day-small-value', s.value));
    b.append(disc(s.layer), words);
    return b;
  });
  const pair = el('div', 'day-small');
  pair.append(...small.slice(0, 2));
  // One left over takes the whole row.
  if (small.length % 2) small.at(-1)!.dataset.wide = 'true';
  grid.append(pair, ...small.slice(2));
  const d = c.danger, b = tile(d.layer, 'day-tile-danger');
  b.append(disc(d.layer));
  if (d.bands.length) {
    const bands = el('span', 'day-bands');
    for (const x of d.bands) {
      const cell = el('span', 'day-band'), rating = el('span', 'day-rating', x.text);
      rating.style.background = x.color;
      rating.style.color = x.ink;
      cell.append(el('span', '', x.band), rating);
      bands.append(cell);
    }
    b.append(bands, el('span', 'day-danger-note', d.note));
  } else {
    const words = el('span', 'day-danger-words');
    words.append(el('span', '', 'Avalanche'), el('span', '', d.note));
    b.append(words);
  }
  grid.append(b);
  return grid;
});
