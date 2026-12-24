// The pulled-up card's shared parts from Round 5 of the card redesign (Kaden,
// Dec 15 2026): a calculated value as a sum, the height × time grid, and the
// small bar chart per height. One renderer for every layer.
import type { Card } from '../../layers/contract';
import { formatAxisTime, formatElevation, formatWhen } from '../../core/units/format';
import { dayStart } from '../../core/time/window';
import { barsFor } from '../../core/time/bins';
import { drawArrow, drawBars, midnights } from './bars';
import { canvasBox, canvasFont, css, el, fitCanvas } from './dom';
import { icons } from './icons';
import { formatCursorTime, formatDistance } from '../../core/units/format';

const H = 3_600_000;

function head(title: string, meta?: string) {
  const h = el('div', 'card-head');
  h.append(el('span', 'card-title', title));
  if (meta) h.append(el('span', 'card-meta', meta));
  return h;
}

/**
 * total = base + each factor: the total first, outlined, then the parts. With a
 * picker, a button beside the title (the feels-like model, Dec 20 2026); with
 * an activity row, boxes under the sum and a line with a button that explains.
 * The buttons are wired up by the details (app/shell/sum-picker.ts).
 */
export function renderSum(c: Extract<Card, { kind: 'sum' }>): HTMLElement {
  const card = el('div', 'card card-sum');
  const h = head(c.title);
  if (c.picker) {
    const b = el('button', 'sum-picker');
    b.dataset.key = c.picker.key;
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-label', `${c.picker.title}: ${c.picker.label}`);
    b.append(el('span', 'sum-picker-label', c.picker.label));
    const chev = el('span', 'sum-picker-chevron');
    chev.innerHTML = icons.chevron;
    b.append(chev);
    h.append(b);
  }
  card.append(h);
  if (c.message || !c.total || !c.base) {
    card.append(el('p', 'sum-message', c.message ?? ''));
    return card;
  }
  const row = el('div', 'sum-row');
  const box = (cls: string, text: string, label: string, color?: string) => {
    const cell = el('div', 'sum-cell');
    const b = el('span', `sum-box ${cls}`, text);
    if (color) b.style.setProperty('--sum-color', color);
    cell.append(b, el('span', 'sum-label', label));
    return cell;
  };
  row.append(box('sum-total', c.total.text, c.total.label, c.total.color), el('span', 'sum-op', '='), box('sum-base', c.base.text, c.base.label, c.base.color));
  for (const f of c.factors ?? []) row.append(el('span', 'sum-op', '+'), box('sum-factor', f.text, f.label));
  card.append(row);
  if (c.activity) {
    const acts = el('div', 'sum-acts');
    for (const a of c.activity.cells) {
      const cell = el('div', 'sum-act');
      const v = el('span', 'sum-act-value', a.value);
      v.append(el('span', 'sum-act-unit', a.unit));
      cell.append(el('span', 'sum-act-label', a.label), v, el('span', 'sum-act-note', a.note));
      acts.append(cell);
    }
    const foot = el('div', 'sum-act-foot');
    const info = el('button', 'link-button sum-info');
    info.setAttribute('aria-haspopup', 'dialog');
    info.innerHTML = icons.info;
    info.append(el('span', '', c.activity.info.label));
    foot.append(el('span', 'sum-act-caption', c.activity.foot), info);
    card.append(acts, foot);
  }
  return card;
}

/**
 * Time labels under a chart: the place's midnights and noons (3- or 6-hourly for short spans, if they fit).
 * A label at the very edge is left out, or with `edges` written inwards from its tick.
 */
export function axis(start: Date, end: Date, left: number, right: number, edges = false): HTMLElement {
  const a = el('div', 'grid-axis');
  a.style.marginLeft = `${left}px`;
  a.style.marginRight = `${right}px`;
  const span = end.getTime() - start.getTime();
  const hours = span / H;
  // The room one label takes, on the card of a 390 px phone (334 px inside).
  const room = 42 / (334 - left - right);
  const every = [3, 6, 12, 24].find((e) => e / hours >= room) ?? 24;
  // Ticks on the place's midnight and every few hours after it.
  const d0 = dayStart(start).getTime();
  const t0 = d0 + Math.ceil((start.getTime() - d0) / (every * H)) * every * H;
  for (let t = t0; t < end.getTime(); t += every * H) {
    const at = (t - start.getTime()) / span;
    const edge = at < 0.04 ? 'start' : at > 0.96 ? 'end' : null;
    if (edge && !edges) continue;
    const s = el('span', '', formatAxisTime(new Date(t)));
    if (edge) s.dataset.edge = edge;
    s.style.left = `${at * 100}%`;
    s.dataset.day = String(t === dayStart(new Date(t)).getTime());
    a.append(s);
  }
  return a;
}

/**
 * Height up the side, time along the bottom: each cell its value's colour.
 * The pin's row is outlined; key levels are lines; a tap shows the cell's value.
 */
export function renderHeightTime(c: Extract<Card, { kind: 'height-time' }>): HTMLElement {
  const card = el('div', 'card card-grid');
  card.append(head(c.title, c.meta ?? 'tap a cell for its value'));
  const LEFT = 64;
  const rows = c.heights.length;
  const cols = c.times.length;
  const HEIGHT = Math.max(150, Math.min(220, rows * 16));
  const start = c.times[0]!;
  const end = new Date(c.times[cols - 1]!.getTime() + c.binHours * H);
  let picked: [number, number] | null = null;
  const wrap = el('div', 'grid-wrap');
  const tip = el('div', 'grid-tip');
  tip.hidden = true;
  const canvas = canvasBox('card-canvas grid-canvas', HEIGHT, (ctx, w, h) => {
    const cw = (w - LEFT) / cols;
    const rh = h / rows;
    const ink = css('--ink'), ink3 = css('--ink-3'), card = css('--card');
    // On the cells, whose colours are the same in both themes: a dark line with a pale edge.
    const pale = css('--on-fill'), dark = css('--on-data');
    const gap = Math.min(2, cw * 0.12);
    const yOf = (r: number) => h - (r + 1) * rh;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const cell = c.cells[r]?.[k];
        if (!cell || !cell.color) continue;
        ctx.fillStyle = cell.color;
        ctx.beginPath();
        ctx.roundRect(LEFT + k * cw + gap / 2, yOf(r) + gap / 2, cw - gap, rh - gap, 3.5);
        ctx.fill();
      }
    }
    // Height labels: the top, the middle and the bottom rows, and the pin's.
    ctx.textBaseline = 'middle';
    const label = (r: number, name: string) => {
      const y = Math.min(h - 13, Math.max(13, yOf(r) + rh / 2));
      ctx.fillStyle = ink; ctx.font = canvasFont(700, 12, 'body');
      ctx.fillText(name, 0, y - 6);
      ctx.fillStyle = ink3; ctx.font = canvasFont(600, 12);
      ctx.fillText(formatElevation(c.heights[r]!), 0, y + 7);
    };
    const mid = Math.round((rows - 1) / 2);
    const marks = new Map<number, string>([[rows - 1, 'Peak'], [0, 'Valley']]);
    if (Math.abs(c.pinRow - mid) > 1) marks.set(mid, 'Mid');
    marks.set(c.pinRow, 'Pin');
    for (const [r, n] of marks) if (r >= 0 && r < rows && (n === 'Pin' || Math.abs(r - c.pinRow) > 1)) label(r, n);
    const labels: [string, number][] = [];
    // Key levels (the freezing level), through the columns' middles.
    for (const line of c.lines ?? []) {
      const lo = c.heights[0]!, hi = c.heights[rows - 1]!;
      const yH = (z: number) => h - ((z - lo) / (hi - lo)) * (h - rh) - rh / 2;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      let on = false;
      let lastX = 0, lastY = 0;
      line.heights.forEach((z, k) => {
        if (z === null || !Number.isFinite(z)) { on = false; return; }
        const x = LEFT + (k + 0.5) * cw, y = Math.min(h - 1, Math.max(1, yH(z)));
        if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        on = true; lastX = x; lastY = y;
      });
      ctx.strokeStyle = pale; ctx.lineWidth = 5; ctx.globalAlpha = 0.85; ctx.stroke();
      ctx.strokeStyle = dark; ctx.lineWidth = 2; ctx.globalAlpha = 1; ctx.stroke();
      ctx.restore();
      if (on || lastX) labels.push([line.label, Math.max(10, lastY - 14)]);
    }
    // Wind arrows, drawn after the cells so no cell covers them: every second column, at valley, mid and peak.
    if (c.arrows) {
      for (const r of [1, mid, rows - 2]) {
        for (let k = 0; k < cols; k += 2) {
          const d = c.arrows[r]?.[k];
          if (d === undefined || !Number.isFinite(d)) continue;
          const cx = LEFT + (k + 1) * cw, cy = yOf(r) + rh / 2;
          drawArrow(ctx, cx, cy, d, dark, 7);
          drawArrow(ctx, cx, cy, d, pale, 6);
        }
      }
    }
    // The pin's row, outlined.
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(LEFT - 1, yOf(c.pinRow), w - LEFT, rh, 5);
    ctx.stroke();
    // The time shown: a line with the orange dot at its top.
    const span = end.getTime() - start.getTime();
    const cx = LEFT + ((c.cursor.getTime() - start.getTime()) / span) * (w - LEFT);
    if (cx > LEFT && cx < w) {
      ctx.fillStyle = pale; ctx.globalAlpha = 0.85; ctx.fillRect(cx - 2, 0, 4, h); ctx.globalAlpha = 1;
      ctx.fillStyle = dark; ctx.fillRect(cx - 0.75, 0, 1.5, h);
      timeDot(ctx, cx, 7);
    }
    for (const [text, y] of labels) {
      ctx.font = canvasFont(700, 12, 'body');
      const tw = ctx.measureText(text).width;
      const yy = Math.min(h - 12, Math.max(12, y));
      ctx.fillStyle = card;
      ctx.beginPath(); ctx.roundRect(w - tw - 20, yy - 10, tw + 16, 20, 10); ctx.fill();
      ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.fillText(text, w - 12, yy + 0.5); ctx.textAlign = 'left';
    }
    if (picked) {
      const [r, k] = picked;
      ctx.strokeStyle = pale; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(LEFT + k * cw, yOf(r), cw, rh, 4); ctx.stroke();
      ctx.strokeStyle = dark; ctx.lineWidth = 2; ctx.stroke();
    }
  });
  canvas.addEventListener('click', (e) => {
    const r0 = canvas.getBoundingClientRect();
    const x = e.clientX - r0.left, y = e.clientY - r0.top;
    if (x < LEFT) return;
    const k = Math.min(cols - 1, Math.floor(((x - LEFT) / (r0.width - LEFT)) * cols));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((r0.height - y) / (r0.height / rows))));
    const cell = c.cells[r]?.[k];
    if (!cell) return;
    picked = [r, k];
    tip.hidden = false;
    tip.textContent = `${formatWhen(c.times[k]!, c.cursor)} · ${formatElevation(c.heights[r]!)} · ${cell.text}`;
    tip.style.left = `${Math.min(r0.width - 10, Math.max(10, x))}px`;
    tip.style.top = `${Math.max(0, y - 34)}px`;
    canvas.dispatchEvent(new Event('repaint'));
  });
  wrap.append(canvas, tip);
  card.append(wrap, axis(start, end, LEFT, 0));
  if (c.legend) {
    const lg = el('div', 'legend legend-scale grid-legend');
    const unit = el('span', 'legend-unit', c.legend.unit);
    const track = el('span', 'legend-track');
    const bar = el('span', 'legend-bar legend-bar-wide');
    bar.style.background = c.legend.gradient;
    const ticks = el('span', 'legend-ticks');
    for (const t of c.legend.ticks) { const s = el('span', '', t.text); s.style.setProperty('--at', `${t.at * 100}%`); ticks.append(s); }
    track.append(bar, ticks);
    lg.append(unit, track);
    card.append(lg);
  }
  return card;
}

/** The time shown, as on the card's own time line: an orange dot in a white ring. */
export function timeDot(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 3;
  ctx.fillStyle = css('--on-fill');
  ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = css('--accent');
  ctx.beginPath(); ctx.arc(x, y, 4.75, 0, Math.PI * 2); ctx.fill();
}

/** A small bar chart per height, sharing one scale, each row ending with its total from now. */
export function renderHeightBars(c: Extract<Card, { kind: 'height-bars' }>): HTMLElement {
  const card = el('div', 'card card-height-bars');
  card.append(head(c.title, c.meta));
  const ROW = 62;
  const max = Math.max(0.1, ...c.rows.flatMap((r) => r.bars.map((b) => b.value)));
  const start = c.times[0]!;
  const end = new Date(c.times[c.times.length - 1]!.getTime() + c.binHours * H);
  for (const r of c.rows) {
    const row = el('div', `hb-row${r.pin ? ' hb-pin' : ''}`);
    const top = el('div', 'hb-head');
    const name = el('span', 'hb-name');
    name.append(el('b', '', r.label), el('span', '', ` · ${r.sub}${r.pin ? ' · pin' : ''}`));
    const total = el('span', 'hb-total');
    total.append(el('b', '', r.total), el('span', '', ' from now'));
    top.append(name, total);
    const cv = canvasBox('card-canvas hb-canvas', ROW - 20, (ctx, w, h) => {
      const n = r.bars.length;
      const slot = w / n;
      const gap = Math.max(3, slot * 0.18);
      const bw = slot - gap;
      const base = h - 2;
      const ink = css('--ink'), ink3 = css('--ink-3');
      ctx.strokeStyle = css('--stroke-strong');
      ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(w, base + 0.5); ctx.stroke();
      ctx.strokeStyle = css('--stroke');
      for (const m of midnights(start, end, w)) { ctx.beginPath(); ctx.moveTo(Math.round(m) + 0.5, 0); ctx.lineTo(Math.round(m) + 0.5, base); ctx.stroke(); }
      const span = end.getTime() - start.getTime();
      r.bars.forEach((b, k) => {
        const t = c.times[k]!;
        const past = new Date(t.getTime() + c.binHours * H) <= new Date();
        const cur = c.cursor >= t && c.cursor.getTime() < t.getTime() + c.binHours * H;
        if (b.value <= 0) return;
        const bh = Math.max(3, (b.value / max) * (h - 14));
        const x = k * slot + gap / 2;
        ctx.globalAlpha = past ? 0.45 : 1;
        ctx.fillStyle = b.color;
        const round = Math.min(4, bw / 3, bh / 2);
        ctx.beginPath(); ctx.roundRect(x, base - bh, bw, bh, [round, round, 0, 0]); ctx.fill();
        if (b.text) {
          ctx.font = canvasFont(cur ? 700 : 600, 12);
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = cur ? ink : ink3;
          ctx.fillText(b.text, x + bw / 2, base - bh - 2);
        }
        ctx.globalAlpha = 1;
      });
      const cx = ((c.cursor.getTime() - start.getTime()) / span) * w;
      if (cx > 0 && cx < w) { ctx.fillStyle = css('--accent'); ctx.fillRect(cx - 1, 0, 2, base); }
    });
    row.append(top, cv);
    card.append(row);
  }
  card.append(axis(start, end, 0, 0));
  return card;
}

/** The sun and the moon through a day: height above the horizon, rise and set on it, dots at the selected time. */
export function renderSky(c: Extract<Card, { kind: 'sky' }>): HTMLElement {
  const card = el('div', 'card card-sky');
  card.append(head(c.title, c.meta));
  const n = c.sun.length;
  const end = new Date(c.start.getTime() + (n - 1) * c.stepMinutes * 60_000);
  const canvas = canvasBox('card-canvas sky-canvas', 134, (ctx, w, h) => {
    const sunC = c.sunColor;
    const moonC = css('--ink'), ink3 = css('--ink-3'), stroke = css('--stroke');
    const hz = h - 44;
    const top = 8;
    const maxAlt = Math.max(20, ...c.sun, ...c.moon) * 1.1;
    const x = (k: number) => (k / (n - 1)) * w;
    const y = (a: number) => hz - (a / maxAlt) * (hz - top);
    // Below the horizon: a darker band.
    ctx.fillStyle = css('--fill-control');
    ctx.beginPath(); ctx.roundRect(0, hz, w, h - hz - 8, [0, 0, 8, 8]); ctx.fill();
    ctx.strokeStyle = css('--stroke-strong');
    ctx.beginPath(); ctx.moveTo(0, hz + 0.5); ctx.lineTo(w, hz + 0.5); ctx.stroke();
    for (const g of [10, 20, 30, 40, 50, 60]) {
      if (g > maxAlt) break;
      ctx.strokeStyle = stroke;
      ctx.beginPath(); ctx.moveTo(0, y(g) + 0.5); ctx.lineTo(w, y(g) + 0.5); ctx.stroke();
      ctx.fillStyle = ink3; ctx.font = canvasFont(500, 11); ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${g}°`, w - 2, y(g) - 1);
    }
    const curve = (alt: number[], color: string, dash: number[], width: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, hz + 10);
      ctx.clip();
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = 'round';
      ctx.beginPath();
      // Above the horizon only, with a short dip below it at rise and set.
      let on = false;
      alt.forEach((a, k) => {
        if (a < -3) { on = false; return; }
        const py = y(a);
        if (on) ctx.lineTo(x(k), py); else ctx.moveTo(x(k), py);
        on = true;
      });
      ctx.stroke();
      ctx.restore();
    };
    curve(c.moon, moonC, [1, 4], 2);
    curve(c.sun, sunC, [], 2.5);
    const ck = (c.cursor.getTime() - c.start.getTime()) / (c.stepMinutes * 60_000);
    if (ck >= 0 && ck <= n - 1) {
      const cx = x(ck);
      ctx.fillStyle = css('--accent');
      ctx.fillRect(cx - 0.75, top - 4, 1.5, hz - top + 4);
      const at = (alt: number[]) => { const k0 = Math.floor(ck), t = ck - k0; return alt[k0]! * (1 - t) + (alt[Math.min(n - 1, k0 + 1)]! * t); };
      const ma = at(c.moon), sa = at(c.sun);
      if (ma > -2) {
        const my = y(ma);
        // The moon's own two tones, the same in both themes: its lit part pale, the rest dark, in a dark ring.
        const lit = css('--on-fill'), unlit = css('--switch-off');
        ctx.fillStyle = css('--on-data'); ctx.beginPath(); ctx.arc(cx, my, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = unlit; ctx.beginPath(); ctx.arc(cx, my, 6, 0, Math.PI * 2); ctx.fill();
        // The lit part: a half disc and an ellipse, on the right while growing.
        ctx.save(); ctx.beginPath(); ctx.arc(cx, my, 6, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = lit;
        const side = c.waxing ? 1 : -1;
        ctx.beginPath(); ctx.arc(cx, my, 6, -Math.PI / 2, Math.PI / 2, side < 0); ctx.fill();
        const rx = Math.abs(1 - 2 * c.moonLit) * 6;
        ctx.fillStyle = c.moonLit > 0.5 ? lit : unlit;
        ctx.beginPath(); ctx.ellipse(cx, my, rx, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      if (sa > -2) {
        ctx.fillStyle = sunC; ctx.strokeStyle = css('--on-data'); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, y(sa), 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    // Rise and set times under the horizon: the sun's, then the moon's below, so the two never overlap (near a full moon they come within the hour).
    ctx.font = canvasFont(700, 12); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const m of c.marks) {
      const k = (m.time.getTime() - c.start.getTime()) / (c.stepMinutes * 60_000);
      if (k < 0 || k > n - 1) continue;
      ctx.fillStyle = m.body === 'sun' ? moonC : ink3;
      ctx.fillText(m.text, Math.min(w - 22, Math.max(22, x(k))), hz + (m.body === 'sun' ? 3 : 18));
    }
  });
  card.append(canvas, axis(c.start, end, 0, 0));
  const key = el('div', 'sky-key');
  const item = (cls: string, text: string) => { const s = el('span', 'sky-key-item'); s.append(el('span', cls), text); return s; };
  const sunItem = item('sky-swatch-sun', c.key.sun);
  (sunItem.firstChild as HTMLElement).style.background = c.sunColor;
  key.append(sunItem, item('sky-swatch-moon', c.key.moon));
  card.append(key);
  return card;
}

/** The mountain with its three bands, and the bands by day, as the avalanche bulletin gives them. */
export function renderDangerTable(c: Extract<Card, { kind: 'danger-table' }>): HTMLElement {
  const card = el('div', 'card card-danger');
  if (c.title || c.meta) card.append(head(c.title, c.meta));
  const body = el('div', 'danger-body');
  const cur = Math.max(0, c.days.findIndex((d) => d.current));
  const table = el('div', 'danger-table');
  const pastCount = c.days.filter((d) => d.past).length;
  // With past days the columns stay even (six fit); without, the current day is wider and names its rating.
  const wide = pastCount === 0;
  table.style.gridTemplateColumns = `auto ${c.days.map((_, k) => (wide && k === cur ? '2fr' : '1fr')).join(' ')}`;
  table.append(el('span'));
  // A tap on a day (its name or a cell) moves the time to it: the time bar reads data-at.
  const pick = (e: HTMLElement, k: number) => { const at = c.days[k]?.at; if (at) { e.dataset.at = at.toISOString(); e.classList.add('danger-pick'); } return e; };
  c.days.forEach((d, k) => {
    const head = pick(el('span', `danger-day${d.current ? ' current' : ''}${k === pastCount && pastCount ? ' first-forecast' : ''}`, d.label), k);
    if (d.at) { head.setAttribute('role', 'button'); head.setAttribute('aria-label', `Show ${d.label}`); head.tabIndex = 0; }
    table.append(head);
  });
  for (const r of c.rows) {
    table.append(el('span', 'danger-band', r.band));
    r.cells.forEach((x, k) => {
      const cell = pick(el('span', `danger-cell${k === cur ? ' current' : ''}${c.days[k]?.past ? ' past' : ''}${k === pastCount && pastCount ? ' first-forecast' : ''}`), k);
      cell.style.background = x.color;
      cell.style.color = x.ink;
      cell.append(el('b', '', x.text));
      if (wide && k === cur && x.name) cell.append(el('span', 'danger-name', x.name));
      table.append(cell);
    });
  }
  if (pastCount) {
    // Under the columns: which are past bulletins as issued, which the forecast.
    table.append(el('span'));
    const past = el('span', 'danger-span', 'Past, as issued');
    past.style.gridColumn = `span ${pastCount}`;
    const next = el('span', 'danger-span first-forecast', 'Forecast');
    next.style.gridColumn = `span ${c.days.length - pastCount}`;
    table.append(past, next);
  }
  body.append(table);
  card.append(body);
  if (c.note) card.append(el('span', 'danger-note', c.note));
  return card;
}

/**
 * One layer's part of the Summary (Kaden, Dec 15 2026, Round 8): its name and
 * value now, then that layer's own bar chart on the card's time line (drag to
 * move time), or its own card (Avalanche's danger table).
 */
export function renderLayerSection(c: Extract<Card, { kind: 'layer-section' }>, start: Date, end: Date, inner: (c: Card) => HTMLElement): HTMLElement {
  const card = el('section', 'card layer-section');
  card.dataset.layer = c.layer;
  const h = el('div', 'card-head');
  const title = el('span', 'card-title layer-section-title');
  const dot = el('span', 'layer-section-dot');
  dot.style.background = c.color;
  title.append(dot, c.title);
  h.append(title, el('span', 'layer-section-value', c.value));
  card.append(h);
  if (c.card) card.append(inner(c.card));
  else if (c.bars) {
    const bars = c.bars;
    card.append(canvasBox('card-canvas layer-section-chart', bars.arrows ? 122 : 106, (ctx, w, hh) => drawBars(ctx, w, hh, bars, start, end, c.cursor, new Date())), axis(start, end, 0, 0));
  } else card.append(el('div', 'layer-section-status', c.status ?? ''));
  return card;
}



/** Where the chart was scrolled to (metres of route at its left edge), kept while the card is drawn again. */
let alongScroll: { route: string; m: number } | null = null;

/**
 * "Along the route" (Kaden, Dec 15 2026, Round 9): the layer's value against
 * distance, a bar per stretch in the layer's style over the route's height
 * profile, the key points named under the axis. It scrolls sideways on its
 * own; time does not move. A route left from its middle (the pin) opens there,
 * with distances counted out both ways.
 */
export function renderAlongRoute(c: Extract<Card, { kind: 'along-route' }>): HTMLElement {
  const card = el('div', 'card along-route');
  const h = el('div', 'card-head');
  h.append(el('span', 'card-title', 'Along the route'), el('span', 'along-value', c.chart.value));
  const r = c.route;
  const leave = r.points[r.startAt ?? 0]!;
  const sub = `${r.fallback ? 'Nearest peak ← pin → valley · no trip open' : r.name} · from ${formatCursorTime(leave.t)}`;
  card.append(h, el('div', 'along-sub', sub));
  const scroller = el('div', 'along-scroll');
  const canvas = el('canvas', 'along-canvas');
  const ch = c.chart;
  const H = 120, AXIS = 36, ROW = ch.row ? 22 : 0, TOPROOM = (ch.bars.some((b) => b.arrow !== undefined) ? 16 : 0) + (ch.spans ? 14 : 0);
  const total = r.points.at(-1)!.d || 1;
  scroller.append(canvas);
  card.append(scroller);
  const caption = el('div', 'chart-caption along-caption', ch.caption);
  const scrollKey = `${r.name}|${leave.lng.toFixed(4)},${leave.lat.toFixed(4)}`;
  let scale = 0;
  const paint = () => {
    const view = scroller.clientWidth;
    if (!view) return;
    const slotM = ch.bars.length ? ch.bars[0]!.to - ch.bars[0]!.from || 500 : 500;
    // As many bars in view as the time chart above, the same width (Kaden, Dec 16 2026); the rest scroll sideways.
    const pxPerM = view / barsFor(view) / slotM;
    const W = Math.max(view, Math.ceil(total * pxPerM));
    const HH = TOPROOM + H + AXIS + ROW;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${HH}px`;
    caption.textContent = W > view ? `${ch.caption} · swipe sideways for the rest` : ch.caption;
    const ctx = fitCanvas(canvas, W, HH);
    if (!ctx) return;
    if (!scale) scroller.scrollLeft = alongScroll?.route === scrollKey ? alongScroll.m * pxPerM : r.startAt ? leave.d * pxPerM - view / 2 : 0;
    scale = pxPerM;
    const x = (d: number) => d * pxPerM;
    const ink = css('--ink'), ink3 = css('--ink-3'), stroke = css('--stroke');
    ctx.clearRect(0, 0, W, HH);
    // The route's height profile, faint, behind the bars.
    const eLo = Math.min(...r.points.map((p) => p.e)), eHi = Math.max(...r.points.map((p) => p.e));
    const ey = (e: number) => TOPROOM + H - 2 - ((e - eLo) / Math.max(1, eHi - eLo)) * (H - 24);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, TOPROOM + H);
    for (const p of r.points) ctx.lineTo(x(p.d), ey(p.e));
    ctx.lineTo(x(total), TOPROOM + H);
    ctx.closePath();
    ctx.fillStyle = css('--fill-control');
    ctx.globalAlpha = 0.6;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = css('--stroke-strong');
    ctx.stroke();
    ctx.restore();
    const top = TOPROOM + 16, bottom = TOPROOM + H - 4;
    const range = ch.max - ch.min || 1;
    const y = (v: number) => bottom - ((Math.min(Math.max(v, ch.min), ch.max) - ch.min) / range) * (bottom - top);
    if (ch.guide !== undefined && ch.guide > ch.min && ch.guide < ch.max) {
      ctx.save();
      ctx.strokeStyle = ink3; ctx.globalAlpha = 0.7; ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(0, Math.round(y(ch.guide)) + 0.5); ctx.lineTo(W, Math.round(y(ch.guide)) + 0.5); ctx.stroke();
      ctx.restore();
    }
    ctx.font = canvasFont(600, 12);
    ctx.textAlign = 'center';
    for (const b of ch.bars) {
      if (!Number.isFinite(b.hi) || !b.colorLo || !b.colorHi) continue;
      const slot = x(b.to) - x(b.from);
      const gap = Math.max(3, slot * 0.18);
      const bx = x(b.from) + gap / 2, bw = slot - gap;
      let y1 = y(b.hi), y0 = y(Number.isFinite(b.lo) ? b.lo : b.hi);
      if (y0 - y1 < 8) { const m = (y0 + y1) / 2; y1 = m - 4; y0 = m + 4; }
      if (b.whisker !== undefined && Number.isFinite(b.whisker)) {
        const wy = y(b.whisker), cx = bx + bw / 2;
        ctx.save(); ctx.strokeStyle = ink3; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, y1); ctx.lineTo(cx, wy); ctx.moveTo(cx - 3, wy); ctx.lineTo(cx + 3, wy); ctx.stroke(); ctx.restore();
      }
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, b.colorLo); g.addColorStop(1, b.colorHi);
      ctx.fillStyle = g;
      const round = Math.min(5, bw / 3, (y0 - y1) / 2);
      ctx.beginPath(); ctx.roundRect(bx, y1, bw, y0 - y1, round); ctx.fill();
      ctx.save(); ctx.globalAlpha = 0.22; ctx.strokeStyle = ink; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(bx + 0.5, y1 + 0.5, bw - 1, y0 - y1 - 1, round); ctx.stroke(); ctx.restore();
      if (b.avg !== undefined && Number.isFinite(b.avg) && y0 - y1 >= 14) {
        const my = Math.min(y0 - 4, Math.max(y1 + 4, y(b.avg)));
        ctx.fillStyle = css('--on-fill');
        ctx.beginPath(); ctx.roundRect(bx + 3, my - 1, bw - 6, 2, 1); ctx.fill();
      }
      if (b.inside) {
        ctx.fillStyle = b.ink ?? ink; ctx.font = canvasFont(700, 13);
        ctx.fillText(b.inside, bx + bw / 2, y0 - 6);
        ctx.font = canvasFont(600, 12);
      } else {
        ctx.fillStyle = ink3;
        const labelY = Math.min(y1, b.whisker !== undefined && Number.isFinite(b.whisker) ? y(b.whisker) : y1) - 4;
        ctx.fillText(b.label, bx + bw / 2, labelY);
      }
      if (b.arrow !== undefined && Number.isFinite(b.arrow)) drawArrow(ctx, bx + bw / 2, (ch.spans ? 14 : 0) + 8, b.arrow, ink);
    }
    // Bands named across the top (avalanche).
    if (ch.spans) {
      ctx.textAlign = 'left'; ctx.font = canvasFont(500, 11, 'body'); ctx.fillStyle = ink3;
      ch.spans.forEach((s, k) => {
        // A band's name only where its stretch is wide enough for it.
        if (ctx.measureText(s.label).width + 8 <= x(s.to) - x(s.from)) ctx.fillText(s.label, x(s.from) + 4, 11);
        if (k) { ctx.save(); ctx.strokeStyle = stroke; ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.moveTo(x(s.from), 2); ctx.lineTo(x(s.from), TOPROOM + H); ctx.stroke(); ctx.restore(); }
      });
    }
    // The axis: every kilometre, and the key points by name.
    const ay = TOPROOM + H;
    ctx.textAlign = 'center'; ctx.font = canvasFont(500, 12); ctx.fillStyle = ink3;
    const stepKm = total > 20_000 ? 5 : total > 8_000 ? 2 : 1;
    for (let km = -Math.floor(leave.d / 1000 / stepKm) * stepKm; leave.d + km * 1000 <= total; km += stepKm) {
      const text = formatDistance(Math.abs(km));
      const half = ctx.measureText(text).width / 2;
      // Centred on its place, kept inside the chart at both ends.
      ctx.fillText(text, Math.max(half + 3, Math.min(W - half - 3, x(leave.d + km * 1000))), ay + 12);
    }
    ctx.font = canvasFont(700, 12, 'body');
    let lastRight = -Infinity;
    for (const k of r.keys) {
      const p = r.points[k.i];
      if (!p) continue;
      const px = x(p.d);
      // Names never overlap: one too close to the last is left to its tick.
      const tw = ctx.measureText(k.name).width;
      // Centred on its point, kept inside the chart at both ends.
      const left = Math.max(3, Math.min(W - tw - 3, px - tw / 2));
      if (left < lastRight + 6) continue;
      lastRight = left + tw;
      ctx.strokeStyle = ink3; ctx.beginPath(); ctx.moveTo(px + 0.5, ay + 16); ctx.lineTo(px + 0.5, ay + 21); ctx.stroke();
      ctx.fillStyle = ink;
      ctx.textAlign = 'left';
      ctx.fillText(k.name, left, ay + 31);
    }
    // A row of coloured cells (avalanche: the published ATES rating), under the axis.
    if (ch.row) {
      const ry = ay + AXIS;
      for (const cell of ch.row.cells) {
        ctx.fillStyle = cell.color;
        ctx.strokeStyle = stroke;
        ctx.beginPath(); ctx.roundRect(x(cell.from) + 1, ry, x(cell.to) - x(cell.from) - 2, 14, 3); ctx.fill(); ctx.stroke();
      }
    }
  };
  new ResizeObserver(paint).observe(scroller);
  scroller.addEventListener('scroll', () => { if (scale) alongScroll = { route: scrollKey, m: scroller.scrollLeft / scale }; });
  if (ch.row) card.append(el('div', 'along-row-label', `${ch.row.label}${ch.row.cells.length ? '' : ': none published on this route'}`));
  card.append(caption);
  return card;
}
