// The Waves card's own pictures (Kaden, Dec 26 2026: the look of the
// mockup): the groups of waves out there, what makes them on a lake, and the
// open water each way from the pin. Any layer can use them.
import type { Card } from '../../layers/contract';
import { drawArrow } from './bars';
import { canvasBox, canvasFont, css, el } from './dom';

type Of<K extends Card['kind']> = Extract<Card, { kind: K }>;

function card(title: string, meta?: string): HTMLElement {
  const c = el('div', 'card'), head = el('div', 'card-head');
  head.append(el('span', 'card-title', title));
  if (meta) head.append(el('span', 'card-meta', meta));
  c.append(head);
  return c;
}

export function renderTrains(c: Of<'trains'>): HTMLElement {
  const box = card(c.title);
  for (const r of c.rows) {
    const row = el('div', 'cloud-row'), mid = el('div'), right = el('div');
    mid.append(el('span', 'cloud-name', r.name), el('span', 'cloud-high', r.note));
    right.append(el('span', 'cloud-cover', r.value), el('span', 'cloud-thick', r.sub));
    row.append(canvasBox('', 40, (ctx, w, h) => {
      ctx.fillStyle = r.color;
      ctx.beginPath(); ctx.roundRect(0, 0, w, h, 10); ctx.fill();
      drawArrow(ctx, w / 2, h / 2, r.from, css('--on-data'), 10, css('--on-fill'));
    }), mid, right);
    box.append(row);
  }
  if (c.note) box.append(el('div', 'cloud-empty', c.note));
  return box;
}

export function renderNumbers(c: Of<'numbers'>): HTMLElement {
  const box = card(c.title), row = el('div', 'sum-acts');
  for (const x of c.cells) {
    const cell = el('div', 'sum-act'), v = el('span', 'sum-act-value', x.value);
    v.append(el('span', 'sum-act-unit', x.unit));
    cell.append(el('span', 'sum-act-label', x.label), v, el('span', 'sum-act-note', x.note));
    row.append(cell);
  }
  box.append(row);
  if (c.note) box.append(el('div', 'card-note', c.note));
  return box;
}

const ROSE_PX = 190;
export function renderRose(c: Of<'rose'>): HTMLElement {
  const box = card(c.title, c.meta), n = c.ways.length, most = Math.max(...c.ways), step = (2 * Math.PI) / n;
  const canvas = canvasBox('card-canvas', ROSE_PX, (ctx, w, h) => {
    const cx = w / 2, cy = h / 2, r = h / 2 - 20, use = Math.round((c.from / 360) * n) % n;
    ctx.strokeStyle = css('--stroke');
    for (const k of [0.5, 1]) { ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, 2 * Math.PI); ctx.stroke(); }
    c.ways.forEach((v, i) => {
      const a = (i - 0.42) * step - Math.PI / 2, b = (i + 0.42) * step - Math.PI / 2;
      ctx.fillStyle = i === use ? css('--accent') : c.color;
      ctx.globalAlpha = i === use ? 1 : 0.55;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, Math.max(3, (v / most) * r), a, b); ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.font = canvasFont(700, 12, 'body'); ctx.fillStyle = css('--ink-2'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [text, a] of [['N', 0], ['E', 0.5], ['S', 1], ['W', 1.5]] as const) ctx.fillText(text, cx + Math.sin(a * Math.PI) * (r + 11), cy - Math.cos(a * Math.PI) * (r + 11));
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', c.note ?? c.title);
  box.append(canvas);
  if (c.note) box.append(el('div', 'card-note', c.note));
  return box;
}
