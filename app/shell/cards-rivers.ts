// The Rivers card's own pictures (Kaden, Dec 26 2026: the look of the
// mockup): the rapids with their classes, what was measured and is forecast,
// the river's year, and what an estimate is made of. Any layer can use them.
import tokens from '../../design/tokens.json';
import type { Card } from '../../layers/contract';
import { axis } from './cards-grid';
import { canvasBox, canvasFont, css, el } from './dom';

type Of<K extends Card['kind']> = Extract<Card, { kind: K }>;

/** Two waves: the sign for rapids, on the map and in the card. */
export const RAPIDS_ICON = '<svg viewBox="0 0 16 14" width="18" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 5 4.7 2 8 5l3.3-3 3.2 3M1.5 11l3.2-3L8 11l3.3-3 3.2 3"/></svg>';

function card(title: string, meta?: string): HTMLElement {
  const c = el('div', 'card'), head = el('div', 'card-head');
  head.append(el('span', 'card-title', title));
  if (meta) head.append(el('span', 'card-meta', meta));
  c.append(head);
  return c;
}

export function renderRapids(c: Of<'rapids'>): HTMLElement {
  const box = card(c.title, c.meta);
  box.classList.add('card-rapids');
  if (c.now) {
    const now = el('div', 'rapid-now');
    now.append(el('strong', '', c.now.text), el('span', '', c.now.note));
    box.append(now);
  }
  if (c.scale) {
    const s = c.scale, n = s.steps.length, colors = tokens.data.rivers.rapids;
    const canvas = canvasBox('card-canvas', 78, (x, w) => {
      const y = 30, left = 8, wide = w - 16, px = (v: number) => left + wide * v;
      s.steps.forEach((name, i) => {
        x.fillStyle = colors[Math.min(colors.length - 1, i)]!;
        x.beginPath(); x.roundRect(px(i / n) + (i ? 1 : 0), y - 5, wide / n - (i ? 1 : 0), 10, i === 0 ? [5, 0, 0, 5] : i === n - 1 ? [0, 5, 5, 0] : 0); x.fill();
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = css('--ink'); x.font = canvasFont(700, 14, 'body');
        x.fillText(name, px((i + 0.5) / n), y + 19);
      });
      x.fillStyle = css('--ink-2'); x.font = canvasFont(600, 12);
      s.marks.forEach((m, i) => x.fillText(m, px((i + 1) / n), y + 38));
      const a = px(s.at), b = s.to === null ? a : px(s.to);
      if (Math.abs(b - a) > 16) {
        const way = Math.sign(b - a);
        x.strokeStyle = css('--ink'); x.lineWidth = 2; x.lineCap = 'round';
        x.beginPath(); x.moveTo(a + way * 11, y - 18); x.lineTo(b, y - 18); x.moveTo(b - way * 5, y - 23); x.lineTo(b, y - 18); x.lineTo(b - way * 5, y - 13); x.stroke();
      }
      x.beginPath(); x.arc(a, y, 10, 0, 7); x.fillStyle = css('--card'); x.fill();
      x.beginPath(); x.arc(a, y, 7.5, 0, 7); x.fillStyle = css('--accent'); x.fill();
    });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Class by flow: ${s.steps.map((name, i) => (i ? `${name} from ${s.marks[i - 1]}` : name)).join(', ')}`);
    box.append(canvas);
  }
  if (c.days?.length) {
    const row = el('div', 'rapid-days');
    for (const d of c.days) { const day = el('div', 'rapid-day', d.label); day.append(el('strong', '', d.text), el('span', '', d.note)); row.append(day); }
    box.append(row);
  }
  const list = el('div', 'rapid-list');
  for (const r of c.list) {
    const row = el('div', 'rapid-row'), badge = el('span', 'rapid-class', r.badge ?? ''), words = el('div');
    if (!r.badge) badge.innerHTML = RAPIDS_ICON;
    words.append(el('span', 'rapid-name', r.name));
    if (r.note) words.append(el('span', 'rapid-note', r.note));
    row.append(badge, words);
    list.append(row);
  }
  box.append(list, el('div', 'card-note', c.note));
  return box;
}

const STEPS = [1, 2, 5];
/** Round steps for about four lines up to `most`. */
function lines(most: number): number[] {
  const unit = 10 ** Math.floor(Math.log10(most / 4)), step = [...STEPS, 10].map((s) => s * unit).find((s) => most / s <= 4.5) ?? unit * 10;
  return Array.from({ length: Math.floor(most / step) }, (_, k) => (k + 1) * step);
}

export function renderMeasuredForecast(c: Of<'measured-forecast'>): HTMLElement {
  const box = card(c.title, c.meta), from = c.start.getTime(), span = c.end.getTime() - from;
  const shown = c.points.filter((p) => p.at.getTime() >= from - 3_600_000 && p.at.getTime() <= from + span + 3_600_000);
  const measured = shown.filter((p) => p.at <= c.now), ahead = shown.filter((p) => p.at > c.now), most = Math.max(...shown.map((p) => Math.max(p.value, p.hi || 0)), 0.01) * 1.12;
  const canvas = canvasBox('card-canvas', 140, (x, w, h) => {
    const X = (t: Date) => ((t.getTime() - from) / span) * w, Y = (v: number) => h - 4 - (v / most) * (h - 12);
    const grid = lines(most);
    x.fillStyle = css('--stroke');
    for (const v of grid) x.fillRect(0, Math.round(Y(v)), w, 1);
    const joined = measured.length ? [measured.at(-1)!, ...ahead] : ahead;
    if (joined.length > 1) {
      x.fillStyle = c.color; x.globalAlpha = 0.2;
      x.beginPath();
      joined.forEach((p) => x.lineTo(X(p.at), Y(p.hi || p.value)));
      [...joined].reverse().forEach((p) => x.lineTo(X(p.at), Y(p.lo || p.value)));
      x.fill(); x.globalAlpha = 1;
      x.strokeStyle = c.color; x.lineWidth = 2.5; x.lineJoin = 'round';
      x.beginPath(); joined.forEach((p) => x.lineTo(X(p.at), Y(p.value))); x.stroke();
    }
    x.fillStyle = css('--accent');
    measured.forEach((p) => { x.beginPath(); x.arc(X(p.at), Y(p.value), 2.4, 0, 7); x.fill(); });
    x.font = canvasFont(600, 12); x.textAlign = 'left'; x.textBaseline = 'middle';
    for (const v of grid) { x.strokeStyle = css('--card'); x.lineWidth = 4; x.strokeText(c.format(v), 0, Y(v)); x.fillStyle = css('--ink-2'); x.fillText(c.format(v), 0, Y(v)); }
    const at = X(c.cursor);
    x.fillStyle = css('--ink'); x.fillRect(at - 0.75, 0, 1.5, h);
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${c.title}, up to ${c.format(Math.max(...shown.map((p) => p.value), 0))}`);
  box.append(canvas, axis(c.start, c.end, 0, 0), key(['dot', 'Measured', 'var(--accent)'], ['line', 'Forecast', c.color], ['band', 'Likely range', c.color]));
  return box;
}

function key(...items: [kind: string, text: string, color: string][]): HTMLElement {
  const row = el('div', 'river-key');
  for (const [kind, text, color] of items) {
    const mark = el('i'), item = el('span');
    mark.dataset.kind = kind; mark.style.setProperty('--key', color);
    item.append(mark, text); row.append(item);
  }
  return row;
}

/** Days further apart than this (in months) are not joined. */
const YEAR_GAP = 0.15;
/** A flood taller than this many times the usual months runs off the top, with its flow written there: else it flattens the rest of the year. */
const YEAR_TOP = 1.8;
export function renderYear(c: Of<'year'>): HTMLElement {
  const box = card(c.title, c.meta), peak = c.line.reduce<{ x: number; value: number }>((a, b) => (b.value > a.value ? b : a), { x: 0, value: 0 });
  const usual = Math.max(...c.months.flatMap((m) => [m.box?.hi ?? 0, m.average ?? 0]), c.at?.value ?? 0, 0.01), over = peak.value > usual * YEAR_TOP, most = over ? usual * YEAR_TOP : Math.max(usual, peak.value) * 1.08;
  if (c.now) {
    const now = el('div', 'rapid-now year-now');
    now.append(el('strong', '', c.now.text), el('span', '', c.now.note));
    box.append(now);
  }
  const canvas = canvasBox('card-canvas', 170, (x, w, h) => {
    const top = over ? 20 : 8, Y = (v: number) => h - 20 - (Math.min(v, most) / most) * (h - 20 - top), wide = w / 12, grid = lines(most);
    x.fillStyle = css('--stroke');
    for (const v of grid) x.fillRect(0, Math.round(Y(v)), w, 1);
    c.months.forEach((m, i) => {
      x.font = canvasFont(i === 11 ? 700 : 600, 12, 'body'); x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = css(i === 11 ? '--ink' : '--ink-2');
      x.fillText(m.name[0]!, (i + 0.5) * wide, h - 3);
      if (!m.box) return;
      x.fillStyle = m.box.color; x.globalAlpha = 0.3;
      x.beginPath(); x.roundRect(i * wide + 2, Y(m.box.hi), wide - 4, Math.max(2, Y(m.box.lo) - Y(m.box.hi)), 5); x.fill();
      x.globalAlpha = 1;
    });
    x.strokeStyle = css('--accent'); x.lineWidth = 2; x.lineJoin = 'round'; x.lineCap = 'round';
    x.beginPath();
    c.line.forEach((p, i) => { if (i && p.x - c.line[i - 1]!.x < YEAR_GAP) x.lineTo(p.x * wide, Y(p.value)); else x.moveTo(p.x * wide, Y(p.value)); });
    x.stroke();
    x.fillStyle = css('--ink');
    c.months.forEach((m, i) => { if (m.average !== null) x.fillRect(i * wide + 2, Y(m.average) - 1.25, wide - 4, 2.5); });
    const write = (text: string, at: number, y: number, ink: string) => { x.strokeStyle = css('--card'); x.lineWidth = 4; x.strokeText(text, at, y); x.fillStyle = css(ink); x.fillText(text, at, y); };
    x.font = canvasFont(600, 12); x.textAlign = 'left'; x.textBaseline = 'middle';
    for (const v of grid) write(c.format(v), 0, Y(v), '--ink-2');
    x.textAlign = 'center'; x.font = canvasFont(700, 12);
    if (over) write(c.format(peak.value), Math.min(w - 18, Math.max(18, peak.x * wide)), 9, '--ink');
    if (!c.at) return;
    const at = Math.min(w - 9, Math.max(9, c.at.x * wide)), y = Y(c.at.value);
    x.beginPath(); x.arc(at, y, 8, 0, 7); x.fillStyle = css('--card'); x.fill();
    x.beginPath(); x.arc(at, y, 5.5, 0, 7); x.fillStyle = css('--accent'); x.fill();
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${c.title}, ${c.months[0]!.name} to ${c.months[11]!.name}, against each month’s average${c.now ? `: ${c.now.text}, ${c.now.note}` : ''}`);
  const items: Parameters<typeof key> = [];
  if (c.line.length) items.push(['line', 'This past year', 'var(--accent)']);
  if (c.months.some((m) => m.average !== null)) items.push(['line', 'Month’s average', 'var(--ink)']);
  items.push(['band', 'Most days', 'var(--ink)']);
  box.append(canvas, key(...items), el('div', 'card-note', c.note));
  return box;
}

export function renderShares(c: Of<'shares'>): HTMLElement {
  const box = card(c.title, c.meta), list = el('div', 'rapid-list');
  for (const r of c.rows) {
    const row = el('div', 'share-row'), chip = el('i'), words = el('div');
    chip.style.background = r.color;
    words.append(el('span', 'rapid-name', r.name), el('span', 'rapid-note', r.note));
    row.append(chip, words, el('strong', '', r.share));
    list.append(row);
  }
  box.append(list);
  if (c.note) box.append(el('div', 'card-note', c.note));
  return box;
}
