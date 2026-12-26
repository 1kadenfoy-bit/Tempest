// The Tides card's own pictures (Kaden, Dec 26 2026: the look of the mockup):
// plain rows of facts, the highs and lows day by day, and the month ahead with
// its moons. Any layer can use them.
import type { Card } from '../../layers/contract';
import { canvasBox, canvasFont, css, el } from './dom';

type Of<K extends Card['kind']> = Extract<Card, { kind: K }>;

function card(title: string, meta?: string): HTMLElement {
  const c = el('div', 'card'), head = el('div', 'card-head');
  head.append(el('span', 'card-title', title));
  if (meta) head.append(el('span', 'card-meta', meta));
  c.append(head);
  return c;
}

export function renderRows(c: Of<'rows'>): HTMLElement {
  const box = card(c.title, c.meta), rows = el('div', 'fact-rows');
  for (const r of c.rows) {
    const row = el('div', 'fact-row');
    row.append(el('span', '', r.label), el('strong', '', r.value));
    rows.append(row);
  }
  box.append(rows);
  if (c.note) box.append(el('div', 'card-note', c.note));
  return box;
}

export function renderTurns(c: Of<'turns'>): HTMLElement {
  const box = card(c.title, c.meta), list = el('div', 'turn-days');
  for (const d of c.days) {
    const row = el('div', 'turn-day'), cells = el('div', 'turn-cells');
    row.append(el('span', 'turn-day-name', d.label), cells);
    for (const t of d.turns) {
      const cell = el('div', 'turn'), stripe = el('i');
      cell.dataset.past = String(t.past);
      cell.setAttribute('aria-label', `${t.high ? 'High' : 'Low'} ${t.text} at ${t.time}`);
      stripe.style.background = t.color;
      cell.append(stripe, el('strong', '', `${t.high ? '▲' : '▼'} ${t.text}`), el('span', '', t.time));
      cells.append(cell);
    }
    list.append(row);
  }
  box.append(list);
  return box;
}

const MONTH_PX = 190;
export function renderMonth(c: Of<'month'>): HTMLElement {
  const box = card(c.title, c.meta), n = c.days.length;
  const top = Math.max(...c.days.map((d) => d.hi)), low = Math.min(0, ...c.days.map((d) => d.lo));
  const canvas = canvasBox('grid-canvas', MONTH_PX, (ctx, w, h) => {
    const slot = w / n, bottom = h - 20, over = 40, y = (v: number) => bottom - ((v - low) / (top - low || 1)) * (bottom - over);
    ctx.fillStyle = css('--stroke');
    for (const v of c.lines) if (v >= low && v <= top) ctx.fillRect(0, Math.round(y(v)), w, 1);
    c.days.forEach((d, k) => {
      const x = k * slot + slot * 0.14, wide = slot * 0.72, mid = x + wide / 2;
      const g = ctx.createLinearGradient(0, y(d.lo), 0, y(d.hi));
      d.colors.forEach((color, i) => g.addColorStop(i / Math.max(1, d.colors.length - 1), color));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(x, y(d.hi), wide, y(d.lo) - y(d.hi), 3); ctx.fill();
      ctx.save(); ctx.globalAlpha = 0.22; ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      if (d.moon) {
        ctx.beginPath(); ctx.arc(mid, 9, 6, 0, 2 * Math.PI);
        ctx.fillStyle = css(d.moon === 'full' ? '--card' : '--ink-2'); ctx.fill();
        ctx.strokeStyle = css('--ink-2'); ctx.lineWidth = 1.5; ctx.stroke();
      }
      // Words at either end stay inside the card.
      const align: CanvasTextAlign = k < 2 ? 'left' : k > n - 3 ? 'right' : 'center', at = k < 2 ? 0 : k > n - 3 ? w : mid;
      ctx.textAlign = align;
      if (d.text) { ctx.font = canvasFont(700, 13); ctx.fillStyle = css('--ink'); ctx.fillText(d.text, at, y(d.hi) - 5); }
      if (d.label) { ctx.font = canvasFont(500, 12); ctx.fillStyle = css('--ink-3'); ctx.fillText(d.label, at, h - 3); }
    });
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${c.title}: the lowest and highest water of each day`);
  box.append(canvas, el('div', 'card-note', c.caption));
  return box;
}
