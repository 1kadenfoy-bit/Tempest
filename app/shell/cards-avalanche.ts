// The avalanche cards of Round 5 (Kaden, Dec 15 2026), laid out like
// Avalanche Canada's forecast page: each problem's four questions (what
// elevation, which slopes, the chances, the expected size) with the
// forecaster's comment, and the issuer's own words for highlights, advice and
// confidence. Words and choices are the issuer's; the scales only mark them.
import type { Card } from '../../layers/contract';
import { ASPECTS, LIKELIHOODS, LIKELIHOOD_WORDS, SIZE_WORDS, type Band } from '../../core/avalanche/danger';
import { issuedHtml } from '../avalanche/html';
import { el } from './dom';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (name: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** The bands as issued ("Below Treeline") to the band's place in the mountain: alpine on top. */
const RING_BANDS: Band[] = ['alp', 'tln', 'btl'];
const BAND_ROW: Record<string, number> = { alpine: 0, treeline: 1, 'below treeline': 2 };
const rowOf = (s: string) => BAND_ROW[s.trim().toLowerCase()];

function tile(title: string, body: Node): HTMLElement {
  const t = el('div', 'avy-q');
  t.append(el('span', 'avy-q-title', title), body);
  return t;
}

/**
 * What elevation: the mountain's three bands, the issued ones lit, with a gap
 * between bands so two lit bands read as two. A band is lit when the issuer
 * names it, or names a slope in it (the US centres name slopes by band only).
 */
function mountain(elevations: string[], slopes: string[] = []): SVGElement {
  const on = new Set<number | undefined>([...elevations.map(rowOf), ...slopes.map((s) => RING_BANDS.indexOf(s.split('_')[1] as Band)).filter((k) => k >= 0)]);
  const W = 76, Hm = 62, GAP = 3;
  const svg = svgEl('svg', { width: W, height: Hm, viewBox: `0 0 ${W} ${Hm}`, role: 'img', 'aria-label': elevations.length ? `Elevation: ${elevations.join(', ')}` : 'Elevation: none given' });
  const ys = [2, Hm * 0.36, Hm * 0.66, Hm - 2];
  const xs = (y: number) => { const t = (y - 2) / (Hm - 4); return [W / 2 - t * (W / 2 - 2), W / 2 + t * (W / 2 - 2)] as const; };
  for (let k = 0; k < 3; k++) {
    const top = ys[k]! + (k ? GAP / 2 : 0), bottom = ys[k + 1]! - (k < 2 ? GAP / 2 : 0);
    const [a0, b0] = xs(top), [a1, b1] = xs(bottom);
    const p = svgEl('polygon', { points: `${a0},${top} ${b0},${top} ${b1},${bottom} ${a1},${bottom}`, 'stroke-width': 1.5 });
    p.setAttribute('class', on.has(k) ? 'avy-lit' : 'avy-unlit');
    svg.append(p);
  }
  return svg;
}

/**
 * Which slopes: eight aspects round, the three bands from the middle (alpine)
 * out (below treeline); a cell is lit when the issuer names that aspect in
 * that band ("N_alp"), as Avalanche Canada's rose does.
 */
function rose(slopes: string[], aspects: string[]): SVGElement {
  const lit = new Set(slopes);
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
      p.setAttribute('class', lit.has(`${name}_${RING_BANDS[k]}`) ? 'avy-lit' : 'avy-unlit');
      p.dataset.slope = `${name}_${RING_BANDS[k]}`;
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

/** The likelihood scale in Avalanche Canada's words, most likely first; a range lights both ends and the steps between. */
const CHANCES = LIKELIHOODS.map((x) => ({ value: x as string, word: LIKELIHOOD_WORDS[x] }));
function chancesOn(issued: string[], steps: { value: string }[]): (k: number) => boolean {
  const at = issued.map((x) => steps.findIndex((s) => s.value === x)).filter((k) => k >= 0);
  if (!at.length) return () => false;
  const lo = Math.min(...at), hi = Math.max(...at);
  return (k) => k >= lo && k <= hi;
}

/** Sizes 5 to 1 with Avalanche Canada's words beside them (Small, Large, Very Large). */
const SIZE_STEPS = [5, 4, 3, 2, 1];
const sizeWord = (n: number) => SIZE_WORDS.find((w) => n >= w.low && n <= w.high)?.word ?? '';
const SIZES = SIZE_STEPS.map((n) => ({ n, word: sizeWord(n) }));
/**
 * The sizes inside the issued range: 1 to 2.5 lights 1 and 2, never 3. A
 * range with no whole size inside (1.5) lights the sizes either side.
 */
function sizesOn(size: { min: string; max: string } | null, steps: number[] = SIZE_STEPS): (k: number) => boolean {
  const lo = size ? Number(size.min) : NaN, hi = size ? Number(size.max) : NaN;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return () => false;
  const a = Math.min(lo, hi), b = Math.max(lo, hi);
  const whole = steps.some((n) => n >= a && n <= b);
  return (k) => { const n = steps[k]!; return whole ? n >= a && n <= b : n >= Math.floor(a) && n <= Math.ceil(b); };
}
const sizeText = (s: { min: string; max: string }) => { const a = String(Number(s.min)), b = String(Number(s.max)); return a === b ? a : `${a} – ${b}`; };

export function renderProblem(c: Extract<Card, { kind: 'avy-problem' }>): HTMLElement {
  const card = el('div', 'card card-avy-problem');
  const h = el('div', 'avy-problem-head');
  h.append(el('span', 'card-title', `PROBLEM ${c.number}`), el('span', 'avy-problem-title', c.name));
  const grid = el('div', 'avy-q-grid');
  // The issuer's own scales where it has them (the US centres), else Avalanche Canada's.
  const chances = c.likelihoodScale ?? CHANCES;
  const sizes = c.sizeScale ?? SIZES;
  grid.append(
    tile('WHAT ELEVATION?', mountain(c.elevations, c.slopes)),
    tile('WHICH SLOPES?', rose(c.slopes, c.aspects)),
    tile('CHANCES OF AVALANCHES?', scale(chances.map((x) => x.word), chancesOn(c.likelihood, chances))),
    tile('EXPECTED SIZE?', scale(sizes.map((x) => `${x.n} ${x.word}`), sizesOn(c.size, sizes.map((x) => x.n)), c.size ? sizeText(c.size) : undefined)),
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
