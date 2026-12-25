// The card's bar chart (Kaden, Dec 15 2026, Round 5 of the card redesign; drawn
// cleaner Dec 23 2026), the same way for every layer: one bar per bar size, a
// small gap between bars, the low-to-high span coloured from the layer's ramp,
// a pale tick for the average, and the bar's number written over it. Where the
// forecast has a bar with nothing in it, a small flat one lies at the bottom
// (Kaden, Dec 24 2026: no words, "just display bars at the very bottom"). The bar
// the cursor is in stands on a soft column with its number bold; bars in the
// past fade. Under the bars runs the time line, with a mark at each midnight.
import type { Bars } from '../../layers/contract';
import { dayStart } from '../../core/time/window';
import { canvasFont, css, el } from './dom';

/** The room over the bars for their numbers, and for wind arrows when shown. */
const NUMBERS = 16;
const ARROWS = 16;
/** The time line's distance from the chart's bottom; the needle's dot (.chart-dot) sits on it. */
const LINE = 6;
/** The gap between the bars and the time line, and the room a strip takes there. */
const GAP = 7;
const STRIP = 7;
/** A bar is never thinner than this, so a steady value still shows. */
const THINNEST = 8;
/** Bars that stand at their own value keep their place: a hardly changed one is a thin line. */
const THINNEST_FLOATING = 4;
/** The room the names of value lines take at the left edge (px). */
const LEVEL_NAMES = 44;
/** The height of a bar with nothing in it: the value is there, and it is zero. */
export const ZERO = 3;

/** A bar's rounded corners, true at any size. */
const barRadius = (bw: number, bh: number) => Math.min(5, bw / 3, bh / 2);

/** Midnights inside a window, as x. */
export function midnights(start: Date, end: Date, w: number): number[] {
  const span = end.getTime() - start.getTime();
  const out: number[] = [];
  for (let d = new Date(dayStart(start).getTime() + 26 * 3_600_000); ; d = new Date(d.getTime() + 24 * 3_600_000)) {
    const m = dayStart(d);
    if (m >= end) return out;
    if (m > start) out.push(((m.getTime() - start.getTime()) / span) * w);
  }
}

export function drawBars(ctx: CanvasRenderingContext2D, w: number, h: number, b: Bars, start: Date, end: Date, cursor: Date, now: Date): void {
  const span = end.getTime() - start.getTime();
  const x = (t: Date) => ((t.getTime() - start.getTime()) / span) * w;
  const top = NUMBERS + (b.arrows ? ARROWS : 0) + 2;
  const line = h - LINE;
  const bottom = line - GAP - (b.stripColor ? STRIP : 0);
  const range = b.max - b.min || 1;
  const y = (v: number) => bottom - ((Math.min(Math.max(v, b.min), b.max) - b.min) / range) * (bottom - top);
  const ink = css('--ink'), ink3 = css('--ink-3'), stroke = css('--stroke'), strong = css('--stroke-strong');

  // The time line, a mark at each midnight, and the days faintly parted above it.
  ctx.strokeStyle = strong;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(1, line); ctx.lineTo(w - 1, line); ctx.stroke();
  ctx.lineCap = 'butt';
  for (const m of midnights(start, end, w)) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(Math.round(m) + 0.5, b.arrows ? ARROWS : 0); ctx.lineTo(Math.round(m) + 0.5, line - 3); ctx.stroke();
    ctx.strokeStyle = strong;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(Math.round(m), line - 3); ctx.lineTo(Math.round(m), line + 4); ctx.stroke();
  }

  if (b.guide !== undefined && b.guide > b.min && b.guide < b.max) {
    ctx.save();
    ctx.strokeStyle = ink3;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.7;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y(b.guide)) + 0.5);
    ctx.lineTo(w, Math.round(y(b.guide)) + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  for (const l of b.levels ?? []) {
    ctx.fillStyle = css('--stroke');
    ctx.fillRect(0, Math.round(y(l.at)), w, 1);
  }

  b.bins.forEach((bin, k) => {
    const x0 = x(bin.start), x1 = x(bin.end);
    const slot = x1 - x0;
    const gap = Math.max(3, slot * 0.18);
    // A last short stretch still gets a sliver.
    const bw = Math.max(1, slot - gap);
    const bx = x0 + gap / 2;
    if (bx + bw < 0 || bx > w) return;
    const past = bin.end <= now;
    const current = cursor >= bin.start && cursor < bin.end;
    if (current) {
      ctx.save();
      ctx.fillStyle = css('--fill-control');
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.roundRect(x0 - 1, b.arrows ? ARROWS - 1 : 0, slot + 2, bottom + 4 - (b.arrows ? ARROWS - 1 : 0), 7);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = past ? 0.45 : 1;
    if (bin.ghost !== undefined && bin.ghost > b.min) {
      const gy = y(bin.ghost);
      ctx.save();
      ctx.strokeStyle = ink3;
      ctx.lineWidth = 1;
      ctx.globalAlpha *= 0.7;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.roundRect(bx + 0.5, gy + 0.5, bw - 1, Math.max(1, y(b.min) - gy - 1), 4);
      ctx.stroke();
      ctx.restore();
    }
    let barTop = y(bin.hi);
    // A bar with no value yet (a radar frame still loading) is left out.
    const missing = !Number.isFinite(bin.hi) || !Number.isFinite(bin.lo);
    const zero = !missing && bin.hi <= b.min && bin.lo <= b.min;
    const empty = missing || zero;
    if (zero) drawZero(ctx, bx, bottom, bw);
    if (!empty) {
      let y0 = y(bin.lo), y1 = y(bin.hi);
      const thin = b.levels ? THINNEST_FLOATING : THINNEST;
      if (y0 - y1 < thin) {
        const m = Math.min(bottom - thin / 2, (y0 + y1) / 2);
        y0 = m + thin / 2; y1 = m - thin / 2;
      }
      barTop = y1;
      ctx.beginPath();
      ctx.roundRect(bx, y1, bw, y0 - y1, barRadius(bw, y0 - y1));
      if (bin.parts) {
        // Stacked parts share the bar's rounded outline.
        const sum = bin.parts.reduce((s, p) => s + p.size, 0) || 1;
        ctx.save();
        ctx.clip();
        let at = y0;
        for (const p of bin.parts) {
          const ph = ((y0 - y1) * p.size) / sum;
          ctx.fillStyle = p.color;
          ctx.fillRect(bx, at - ph, bw, ph + 0.5);
          at -= ph;
        }
        ctx.restore();
      } else {
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, bin.colorLo);
        g.addColorStop(1, bin.colorHi);
        ctx.fillStyle = g;
        ctx.fill();
      }
      // A hairline edge, so pale parts show on the card in both themes.
      ctx.save();
      ctx.globalAlpha *= 0.22;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx + 0.5, y1 + 0.5, Math.max(0.5, bw - 1), y0 - y1 - 1, barRadius(bw, y0 - y1));
      ctx.stroke();
      ctx.restore();
      // The average, where the bar is tall enough for its place in it to say something.
      if (bin.avg !== undefined && Number.isFinite(bin.avg) && y0 - y1 >= 14) {
        const ay = Math.min(y0 - 4, Math.max(y1 + 4, y(bin.avg)));
        ctx.fillStyle = css('--on-fill');
        ctx.beginPath();
        ctx.roundRect(bx + 3, ay - 1, bw - 6, 2, 1);
        ctx.fill();
      }
    }
    // The lines' names stand at the left edge: no number under them.
    if (bin.label && !(b.levels && bx + bw / 2 < LEVEL_NAMES)) {
      ctx.font = canvasFont(current ? 700 : 600, current ? 14 : 12);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = current ? ink : ink3;
      if (current) ctx.globalAlpha = 1;
      const ly = Math.max(NUMBERS + (b.arrows ? ARROWS : 0), (empty ? bottom : barTop) - 2);
      ctx.fillText(bin.label, bx + bw / 2, ly);
    }
    if (b.stripColor && bin.strip) {
      ctx.save();
      ctx.globalAlpha *= 0.35 + 0.65 * Math.min(1, bin.strip);
      ctx.fillStyle = b.stripColor;
      ctx.fillRect(x0, bottom + 4, slot + 0.3, 5);
      ctx.restore();
    }
    const a = b.arrows?.[k];
    if (a !== undefined && Number.isFinite(a)) drawArrow(ctx, bx + bw / 2, 7, a, current ? ink : ink3, 5, css('--card'));
    ctx.globalAlpha = 1;
  });

  ctx.font = canvasFont(600, 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const l of b.levels ?? []) {
    const ly = Math.max(8, y(l.at));
    ctx.strokeStyle = css('--card'); ctx.lineWidth = 4;
    ctx.strokeText(l.text, 10, ly);
    ctx.fillStyle = css('--ink-2');
    ctx.fillText(l.text, 10, ly);
  }
}

/** What the colours of stacked bars, and of the strip under them, mean. */
export function barsKey(key: NonNullable<Bars['key']>): HTMLElement {
  const row = el('span', 'bars-key');
  for (const k of key) {
    const item = el('span', 'bars-key-item');
    const dot = el('i', k.strip ? 'bars-key-strip' : '');
    dot.style.background = k.color;
    item.append(dot, k.text);
    row.append(item);
  }
  return row;
}

/** A bar with nothing in it: the forecast (or the radar) has been here and says zero. */
export function drawZero(ctx: CanvasRenderingContext2D, x: number, bottom: number, width: number): void {
  ctx.fillStyle = css('--stroke-strong');
  ctx.beginPath();
  ctx.roundRect(x, bottom - ZERO, width, ZERO, ZERO / 2);
  ctx.fill();
}

/** A small arrow pointing where the wind blows (it comes from `from` degrees), with an edge in another colour so it shows on any ground. */
export function drawArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, from: number, color: string, len = 5, edge?: string) {
  const a = ((from + 180) * Math.PI) / 180;
  const ux = Math.sin(a), uy = -Math.cos(a);
  const tx = cx + ux * len, ty = cy + uy * len;
  const shaft = new Path2D(), tip = new Path2D();
  shaft.moveTo(cx - ux * len, cy - uy * len);
  shaft.lineTo(tx - ux * 2, ty - uy * 2);
  tip.moveTo(tx, ty);
  tip.lineTo(tx - ux * 4 - uy * 3, ty - uy * 4 + ux * 3);
  tip.lineTo(tx - ux * 4 + uy * 3, ty - uy * 4 - ux * 3);
  tip.closePath();
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = 4.8;
    ctx.stroke(shaft);
    ctx.lineWidth = 3.2;
    ctx.stroke(tip);
  }
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke(shaft);
  ctx.fill(tip);
  ctx.restore();
}
