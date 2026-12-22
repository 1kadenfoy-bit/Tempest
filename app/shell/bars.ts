// The card's bar chart (Kaden, Dec 15 2026, Round 5 of the card redesign),
// drawn the same way for every layer: one bar per bar size, a small gap
// between bars, the low-to-high span coloured from the layer's ramp, a white
// tick for the average, and the bar's number written over it. The bar the
// cursor is in is bold; bars in the past fade.
import type { Bars } from '../../layers/contract';
import { css, el } from './dom';

/** The room over the bars for their numbers, and for wind arrows when shown. */
const NUMBERS = 14;
const ARROWS = 14;

export function drawBars(ctx: CanvasRenderingContext2D, w: number, h: number, b: Bars, start: Date, end: Date, cursor: Date, now: Date): void {
  const span = end.getTime() - start.getTime();
  const x = (t: Date) => ((t.getTime() - start.getTime()) / span) * w;
  const top = NUMBERS + (b.arrows ? ARROWS : 0) + 2;
  const bottom = h - (b.stripColor ? 13 : 4);
  const range = b.max - b.min || 1;
  const y = (v: number) => bottom - ((Math.min(Math.max(v, b.min), b.max) - b.min) / range) * (bottom - top);
  const ink = css('--ink') || '#F2F4F6';
  const ink2 = css('--ink-2') || '#A9B2BC';
  const sheet = css('--sheet') || '#11151A';
  const card = css('--card') || '#1A1F26';

  // The panel the bars stand on (Round 5 board); the arrows, when shown, ride above it.
  ctx.save();
  ctx.fillStyle = card;
  ctx.beginPath();
  ctx.roundRect(0, b.arrows ? ARROWS : 0, w, h - (b.arrows ? ARROWS : 0), 8);
  ctx.fill();
  ctx.restore();

  if (b.guide !== undefined && b.guide > b.min && b.guide < b.max) {
    ctx.save();
    ctx.strokeStyle = ink2;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y(b.guide)) + 0.5);
    ctx.lineTo(w, Math.round(y(b.guide)) + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  if (b.empty && b.bins.every((x) => !(x.hi > b.min))) {
    ctx.fillStyle = ink2;
    ctx.font = '400 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Over what is coming, right of the needle (a sixth of the way in).
    ctx.fillText(b.empty, Math.min(w * 0.58, w - ctx.measureText(b.empty).width / 2 - 12), h / 2);
  }

  b.bins.forEach((bin, k) => {
    const x0 = x(bin.start), x1 = x(bin.end);
    const slot = x1 - x0;
    const gap = Math.max(3, slot * 0.18);
    const bw = slot - gap;
    const bx = x0 + gap / 2;
    if (bx + bw < 0 || bx > w) return;
    const past = bin.end <= now;
    const current = cursor >= bin.start && cursor < bin.end;
    ctx.globalAlpha = past ? 0.45 : 1;
    if (bin.ghost !== undefined && bin.ghost > b.min) {
      const gy = y(bin.ghost);
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.globalAlpha *= 0.4;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.roundRect(bx + 0.5, gy + 0.5, bw - 1, Math.max(1, y(b.min) - gy - 1), 2);
      ctx.stroke();
      ctx.restore();
    }
    let barTop = y(bin.hi);
    // A bar with no value yet (a radar frame still loading) is drawn empty.
    const empty = !Number.isFinite(bin.hi) || !Number.isFinite(bin.lo) || (bin.hi <= b.min && bin.lo <= b.min);
    if (!empty) {
      let y0 = y(bin.lo), y1 = y(bin.hi);
      // A bar is never thinner than 6 px, so a steady value still shows.
      if (y0 - y1 < 6) { const m = (y0 + y1) / 2; y0 = m + 3; y1 = m - 3; }
      barTop = y1;
      if (bin.parts) {
        // Stacked parts share the bar's rounded outline.
        const sum = bin.parts.reduce((s, p) => s + p.size, 0) || 1;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(bx, y1, bw, y0 - y1, Math.min(3, bw / 3));
        ctx.clip();
        let at = y0;
        for (const p of bin.parts) {
          const ph = ((y0 - y1) * p.size) / sum;
          ctx.fillStyle = p.color;
          ctx.fillRect(bx, at - ph, bw, ph + 0.5);
          at -= ph;
        }
        // A thin outline, so white parts show on a light sheet.
        ctx.globalAlpha *= 0.3;
        ctx.strokeStyle = css('--ink');
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      } else {
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, bin.colorLo);
        g.addColorStop(1, bin.colorHi);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(bx, y1, bw, y0 - y1, Math.min(3, bw / 3));
        ctx.fill();
      }
      if (bin.avg !== undefined && Number.isFinite(bin.avg)) {
        const ay = Math.min(y0 - 2, Math.max(y1 + 2, y(bin.avg)));
        ctx.fillStyle = sheet;
        ctx.fillRect(bx, ay - 2, bw, 4);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(bx + 1, ay - 1, bw - 2, 2);
      }
    }
    if (bin.label) {
      ctx.font = `${current ? 700 : 500} ${current ? 10 : 9}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = current ? ink : ink2;
      const ly = Math.max(NUMBERS - 1 + (b.arrows ? ARROWS : 0), (empty ? bottom : barTop) - 2);
      ctx.fillText(bin.label, bx + bw / 2, ly);
    }
    if (b.stripColor && bin.strip) {
      ctx.save();
      ctx.globalAlpha *= 0.35 + 0.65 * Math.min(1, bin.strip);
      ctx.fillStyle = b.stripColor;
      ctx.fillRect(x0, h - 9, slot + 0.3, 5);
      ctx.restore();
    }
    const a = b.arrows?.[k];
    if (a !== undefined && Number.isFinite(a)) drawArrow(ctx, bx + bw / 2, 8, a, ink2);
    ctx.globalAlpha = 1;
  });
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

/** A small arrow pointing where the wind blows (it comes from `from` degrees). */
export function drawArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, from: number, color: string, len = 5) {
  const a = ((from + 180) * Math.PI) / 180;
  const ux = Math.sin(a), uy = -Math.cos(a);
  const tx = cx + ux * len, ty = cy + uy * len;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - ux * len, cy - uy * len);
  ctx.lineTo(tx - ux * 2, ty - uy * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - ux * 4 - uy * 3, ty - uy * 4 + ux * 3);
  ctx.lineTo(tx - ux * 4 + uy * 3, ty - uy * 4 - ux * 3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
