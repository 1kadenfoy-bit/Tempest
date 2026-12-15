// The avalanche cards of Round 5 (Kaden, Dec 15 2026), laid out like
// Avalanche Canada's forecast page: each problem's four questions (what
// elevation, which slopes, the chances, the expected size) with the
// forecaster's comment, and the issuer's own words for highlights, advice and
// confidence. Words and choices are the issuer's; the scales only mark them.
import type { Card } from '../../layers/contract';
import { issuedHtml } from '../avalanche/html';
import { el } from './dom';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (name: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** The bands as issued ("Below Treeline") to the band's place in the mountain: alpine on top. */
const BAND_ROW: Record<string, number> = { alpine: 0, treeline: 1, 'below treeline': 2 };
const rowOf = (s: string) => BAND_ROW[s.trim().toLowerCase()];

function tile(title: string, body: Node): HTMLElement {
  const t = el('div', 'avy-q');
  t.append(el('span', 'avy-q-title', title), body);
  return t;
}

/** What elevation: the mountain's three bands, the issued ones lit. */
function mountain(elevations: string[]): SVGElement {
  const on = new Set(elevations.map(rowOf));
  const W = 76, Hm = 62;
  const svg = svgEl('svg', { width: W, height: Hm, viewBox: `0 0 ${W} ${Hm}`, role: 'img', 'aria-label': elevations.length ? `Elevation: ${elevations.join(', ')}` : 'Elevation: none given' });
  const ys = [2, Hm * 0.36, Hm * 0.66, Hm - 2];
  const xs = (y: number) => { const t = (y - 2) / (Hm - 4); return [W / 2 - t * (W / 2 - 2), W / 2 + t * (W / 2 - 2)] as const; };
  for (let k = 0; k < 3; k++) {
    const [a0, b0] = xs(ys[k]!), [a1, b1] = xs(ys[k + 1]!);
    const p = svgEl('polygon', { points: `${a0},${ys[k]} ${b0},${ys[k]} ${b1},${ys[k + 1]} ${a1},${ys[k + 1]}`, 'stroke-width': 1.5 });
    p.setAttribute('class', on.has(k) ? 'avy-lit' : 'avy-unlit');
    svg.append(p);
  }
  return svg;
}

const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Which slopes: eight aspects round, the three bands from the middle (alpine) out (below treeline), the issued ones lit. */
function rose(aspects: string[], elevations: string[]): SVGElement {
  const dirs = new Set(aspects.map((a) => a.trim().toUpperCase()));
  const bands = new Set(elevations.map(rowOf));
  const S = 76, c = S / 2, radii = [9, 19, 28];
  const svg = svgEl('svg', { width: S + 24, height: S + 20, viewBox: `-12 -10 ${S + 24} ${S + 20}`, role: 'img', 'aria-label': `Slopes: ${aspects.length ? aspects.join(', ') : 'none given'}` });
  const at = (r: number, deg: number) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)] as const;
  ASPECTS.forEach((name, i) => {
    const a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
    for (let k = 0; k < 3; k++) {
      const r0 = k ? radii[k - 1]! : 0, r1 = radii[k]!;
      const [x0, y0] = at(r1, a0), [x1, y1] = at(r1, a1), [x2, y2] = at(r0, a1), [x3, y3] = at(r0, a0);
      const d = r0 ? `M${x0},${y0} A${r1},${r1} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z` : `M${c},${c} L${x0},${y0} A${r1},${r1} 0 0 1 ${x1},${y1} Z`;
      const p = svgEl('path', { d, 'stroke-width': 1 });
      p.setAttribute('class', dirs.has(name) && bands.has(k) ? 'avy-lit' : 'avy-unlit');
      svg.append(p);
    }
  });
  for (const [t, deg] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const) {
    const [x, y] = at(radii[2]! + 7, deg);
    const label = svgEl('text', { x, y: y + 3, 'text-anchor': 'middle', 'font-size': 8 });
    label.setAttribute('class', 'avy-rose-label');
    label.textContent = t;
    svg.append(label);
  }
  return svg;
}

/** A scale, top to bottom, with the issued step or range marked. */
function scale(steps: string[], on: (k: number) => boolean, extra?: string): HTMLElement {
  const box = el('div', 'avy-scale');
  steps.forEach((s, k) => {
    const row = el('span', `avy-step${on(k) ? ' on' : ''}`, s);
    if (extra && on(k) && !steps.slice(0, k).some((_, j) => on(j))) row.append(el('span', 'avy-step-extra', extra));
    box.append(row);
  });
  return box;
}

const CHANCES = ['Almost certain', 'Very likely', 'Likely', 'Possible', 'Unlikely'];
const SIZES = ['5 Biggest', '4 Huge', '3 Very large', '2 Large', '1 Small'];

export function renderProblem(c: Extract<Card, { kind: 'avy-problem' }>): HTMLElement {
  const card = el('div', 'card card-avy-problem');
  const h = el('div', 'avy-problem-head');
  h.append(el('span', 'card-title', `PROBLEM ${c.number}`), el('span', 'avy-problem-title', c.name));
  const grid = el('div', 'avy-q-grid');
  const said = (c.likelihood ?? '').trim().toLowerCase();
  const lo = c.size ? Number(c.size.min) : NaN, hi = c.size ? Number(c.size.max) : NaN;
  grid.append(
    tile('WHAT ELEVATION?', mountain(c.elevations)),
    tile('WHICH SLOPES?', rose(c.aspects, c.elevations)),
    tile('CHANCES OF AVALANCHES?', scale(CHANCES, (k) => CHANCES[k]!.toLowerCase() === said)),
    tile('EXPECTED SIZE?', scale(SIZES, (k) => { const n = 5 - k; return Number.isFinite(lo) && Number.isFinite(hi) && n >= Math.floor(lo) && n <= Math.ceil(hi); }, c.size ? (c.size.min === c.size.max ? c.size.min : `${c.size.min} – ${c.size.max}`) : undefined)),
  );
  card.append(h, grid);
  if (c.html.trim()) card.append(issuedHtml(c.html));
  return card;
}

export function renderIssued(c: Extract<Card, { kind: 'issued' }>): HTMLElement {
  const body = el('div', 'avy-issued');
  if (c.html) body.append(issuedHtml(c.html));
  if (c.items?.length) {
    const ul = el('ul', 'avy-text');
    for (const i of c.items) ul.append(el('li', '', i));
    body.append(ul);
  }
  if (c.folded) {
    const d = el('details', 'card card-expand card-issued');
    const s = el('summary');
    s.append(el('span', 'card-title', c.title));
    if (c.meta) s.append(el('span', 'card-meta', c.meta));
    d.append(s, body);
    return d;
  }
  const card = el('div', 'card card-issued');
  const h = el('div', 'card-head');
  h.append(el('span', 'card-title', c.title));
  if (c.meta) h.append(el('span', 'card-meta', c.meta));
  card.append(h, body);
  return card;
}

export function renderLink(c: Extract<Card, { kind: 'link' }>): HTMLElement {
  const card = el('div', 'card card-link');
  if (c.note) card.append(el('span', 'card-link-note', c.note));
  const a = el('a', 'link-button');
  a.href = c.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = c.text;
  card.append(a);
  return card;
}
