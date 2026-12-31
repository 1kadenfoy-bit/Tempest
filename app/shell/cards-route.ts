// "Along the route" (Kaden, Dec 15 2026, Round 9), drawn like the Clouds card's
// side view (Kaden, Dec 24 2026: "this side view should almost be what the
// route graph looks like"): the ground the route crosses against the sky, each
// stretch coloured inside by the layer's value there, its number over the
// ridge. One renderer for every layer. It scrolls sideways on its own; time
// does not move. A route left from its middle (the pin) opens there, with
// distances counted out both ways. Clouds stand over the ground at their real
// heights, on the side view's own scale (Kaden, Dec 25 2026).
import type { Card } from '../../layers/contract';
import { barsFor } from '../../core/time/bins';
import { formatCursorTime, formatDistance, formatElevation } from '../../core/units/format';
import { drawArrow } from './bars';
import { at, cloudName, GROUND, heightMarks, paintSky, RIDGE, riseOf, SIDE_HEIGHT, SKY, words } from './cards-clouds';
import { canvasBox, canvasFont, css, el, fitCanvas } from './dom';

/** The picture's height, then the axis under it and the row of cells some layers add (px). */
const GROUND_PICTURE = 190, AXIS = 38, ROW = 22;
/** The lowest ground stands this high in the picture, so a valley still has room for its colour. */
const FOOT = 30;
/** A stretch the forecast has, with nothing to colour (dry, no sun). */
const NOTHING = 'rgba(214,224,234,0.16)';

/** Where the chart was scrolled to (metres of route at its left edge), kept while the card is drawn again. */
let kept: { route: string; m: number } | null = null;
/** Notes where the chart on screen stands. A swipe's own word comes a frame later, and a card drawn again in between would miss it. */
let note = () => {};

export function renderAlongRoute(c: Extract<Card, { kind: 'along-route' }>): HTMLElement {
  note();
  const card = el('div', 'card along-route');
  const head = el('div', 'card-head');
  const { chart: ch, route: r } = c;
  const sky = ch.sky;
  const PICTURE = sky ? SIDE_HEIGHT : GROUND_PICTURE;
  head.append(el('span', 'card-title', 'Along the route'), el('span', 'along-value', ch.value));
  const leave = r.points[r.startAt ?? 0]!;
  card.append(head, el('div', 'along-sub', `${r.name} · from ${formatCursorTime(leave.t)}`));
  const scroller = el('div', 'along-scroll');
  const canvas = el('canvas', 'along-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Along the route: ${ch.value}`);
  scroller.append(canvas);
  const frame = el('div', 'along-frame');
  frame.append(scroller);
  // The heights stay at the right edge while the picture scrolls under them.
  if (sky) {
    const marks = canvasBox('along-marks', PICTURE, (ctx, w, h) => heightMarks(ctx, w, h, sky.top));
    marks.setAttribute('aria-hidden', 'true');
    frame.append(marks);
  }
  card.append(frame);

  const total = r.points.at(-1)!.d || 1;
  const low = Math.min(...r.points.map((p) => p.e)), high = Math.max(...r.points.map((p) => p.e));
  const over = 34 + (ch.bars.some((b) => b.arrow !== undefined) ? 18 : 0) + (ch.spans ? 16 : 0);
  const y = (e: number) => sky ? PICTURE * (1 - riseOf(Math.max(0, e), sky.top)) : PICTURE - FOOT - ((e - low) / Math.max(1, high - low)) * (PICTURE - FOOT - over);
  const key = `${r.name}|${leave.lng.toFixed(4)},${leave.lat.toFixed(4)}`;
  let scale = 0, painted = 0;
  const paint = () => {
    const view = scroller.clientWidth;
    if (!view || view === painted) return;
    painted = view;
    const slotM = ch.bars.length ? ch.bars[0]!.to - ch.bars[0]!.from || 500 : 500;
    // As many stretches in view as the time chart above has bars, the same width (Kaden, Dec 16 2026); the rest scroll sideways.
    const pxPerM = view / barsFor(view) / slotM;
    const W = Math.max(view, Math.ceil(total * pxPerM)), H = PICTURE + AXIS + (ch.row ? ROW : 0);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    const ctx = fitCanvas(canvas, W, H);
    if (!ctx) return;
    if (!scale) scroller.scrollLeft = kept?.route === key ? kept.m * pxPerM : r.startAt ? leave.d * pxPerM - view / 2 : 0;
    scale = pxPerM;
    const x = (d: number) => d * pxPerM;

    // The sky, and the ground under it.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, W, PICTURE, 12);
    ctx.clip();
    if (sky) {
      const cols = sky.columns;
      paintSky(ctx, W, PICTURE, sky.top, 22, (f, z) => {
        const d = (f * W) / pxPerM;
        let k = 0;
        while (k + 1 < cols.length && cols[k + 1]!.d <= d) k++;
        const a = cols[k]!, b = cols[k + 1] ?? a, p = b === a ? 0 : Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d)));
        return (a.cover ? at(a.cover, z / sky.top) * (1 - p) : 0) + (b.cover ? at(b.cover, z / sky.top) * p : 0);
      });
    } else {
      const plain = ctx.createLinearGradient(0, 0, 0, PICTURE);
      plain.addColorStop(0, SKY[0]);
      plain.addColorStop(1, SKY[1]);
      ctx.fillStyle = plain;
      ctx.fillRect(0, 0, W, PICTURE);
    }
    const ridge = new Path2D(), ground = new Path2D();
    ground.moveTo(0, PICTURE);
    ground.lineTo(0, y(r.points[0]!.e));
    r.points.forEach((p, k) => { ground.lineTo(x(p.d), y(p.e)); if (k) ridge.lineTo(x(p.d), y(p.e)); else ridge.moveTo(x(p.d), y(p.e)); });
    // The last of the picture's width, where the route is shorter than the view, is level ground.
    ground.lineTo(W, y(r.points.at(-1)!.e));
    ground.lineTo(W, PICTURE);
    ground.closePath();
    ctx.fillStyle = GROUND;
    ctx.fill(ground);
    // Each stretch's value, strongest at the surface.
    const tops = ch.bars.map((b) => Math.min(...r.points.filter((p) => p.d >= b.from && p.d <= b.to).map((p) => y(p.e)), PICTURE - FOOT));
    ctx.save();
    ctx.clip(ground);
    if (!sky) ch.bars.forEach((b, k) => {
      const slot = x(b.to) - x(b.from), gap = Math.min(3, slot * 0.18);
      ctx.fillStyle = b.color ?? NOTHING;
      ctx.fillRect(x(b.from) + gap / 2, tops[k]!, slot - gap, PICTURE - tops[k]!);
    });
    const deep = ctx.createLinearGradient(0, over, 0, PICTURE);
    deep.addColorStop(0, 'rgba(30,40,38,0)');
    deep.addColorStop(1, 'rgba(30,40,38,0.55)');
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, W, PICTURE);
    ctx.restore();
    ctx.strokeStyle = RIDGE;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke(ridge);
    if (sky) {
      // The ground where the walker is in cloud.
      ctx.save();
      ctx.beginPath();
      for (const b of ch.bars) if (b.color) ctx.rect(x(b.from), 0, x(b.to) - x(b.from), PICTURE);
      ctx.clip();
      ctx.strokeStyle = ch.bars.find((b) => b.color)?.color ?? RIDGE;
      ctx.lineWidth = 4;
      ctx.stroke(ridge);
      ctx.restore();
      for (const l of sky.labels) cloudName(ctx, l.name, l.note, x(l.d), y(l.height), W, PICTURE);
      // Hours the forecast does not reach are said, not left looking clear.
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      sky.columns.forEach((q, k) => { if (!q.cover && (k === 0 || sky.columns[k - 1]!.cover)) words(ctx, 'No forecast', x(ch.bars[k]!.from) + 8, 14); });
    }

    // The numbers over the ridge, and where the wind blows.
    ch.bars.forEach((b, k) => {
      const cx = (x(b.from) + x(b.to)) / 2, top = tops[k]!;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (b.label) words(ctx, b.label, cx, top - 7, 700, 12);
      if (b.arrow !== undefined && Number.isFinite(b.arrow)) drawArrow(ctx, cx, top - 28, b.arrow, css('--on-fill'), 6, css('--on-data'));
      if (b.inside) {
        ctx.font = canvasFont(700, 13);
        ctx.fillStyle = b.ink ?? css('--on-fill');
        ctx.fillText(b.inside, cx, y(r.points.find((p) => p.d >= (b.from + b.to) / 2)?.e ?? low) + 19);
      }
    });
    // Bands named across the top (avalanche), where a band's stretch is wide enough for its name.
    ctx.textAlign = 'left';
    ch.spans?.forEach((s, k) => {
      ctx.font = canvasFont(600, 12, 'body');
      if (ctx.measureText(s.label).width + 10 <= x(s.to) - x(s.from)) words(ctx, s.label, x(s.from) + 5, 14);
      if (k) { ctx.strokeStyle = RIDGE; ctx.lineWidth = 1; ctx.globalAlpha = 0.5; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x(s.from), 2); ctx.lineTo(x(s.from), PICTURE); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
    });
    // The named places on the ridge.
    for (const k of r.keys) {
      const p = r.points[k.i];
      if (!p) continue;
      ctx.beginPath(); ctx.arc(x(p.d), y(p.e), 5, 0, 7); ctx.fillStyle = css('--on-data'); ctx.fill();
      ctx.beginPath(); ctx.arc(x(p.d), y(p.e), 3.2, 0, 7); ctx.fillStyle = css('--on-fill'); ctx.fill();
    }
    ctx.restore();

    // Under the picture: the distance, and the named places with their heights.
    const ink = css('--ink'), ink3 = css('--ink-3');
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center'; ctx.font = canvasFont(500, 12); ctx.fillStyle = ink3;
    const stepKm = total > 20_000 ? 5 : total > 8_000 ? 2 : 1;
    for (let km = -Math.floor(leave.d / 1000 / stepKm) * stepKm; leave.d + km * 1000 <= total; km += stepKm) {
      const text = formatDistance(Math.abs(km)), half = ctx.measureText(text).width / 2;
      // Centred on its place, kept inside the chart at both ends.
      ctx.fillText(text, Math.max(half + 3, Math.min(W - half - 3, x(leave.d + km * 1000))), PICTURE + 15);
    }
    ctx.textAlign = 'left';
    let lastRight = -Infinity;
    for (const k of r.keys) {
      const p = r.points[k.i];
      if (!p) continue;
      const height = ` ${formatElevation(p.e)}`;
      ctx.font = canvasFont(600, 12);
      const hw = ctx.measureText(height).width;
      ctx.font = canvasFont(700, 12, 'body');
      const nw = ctx.measureText(k.name).width;
      const left = Math.max(3, Math.min(W - nw - hw - 3, x(p.d) - (nw + hw) / 2));
      // Names never overlap: one too close to the last is left to its dot.
      if (left < lastRight + 8) continue;
      lastRight = left + nw + hw;
      ctx.fillStyle = ink;
      ctx.fillText(k.name, left, PICTURE + 33);
      ctx.font = canvasFont(600, 12);
      ctx.fillStyle = ink3;
      ctx.fillText(height, left + nw, PICTURE + 33);
    }
    // A row of coloured cells (avalanche: the published ATES rating), under the axis.
    for (const cell of ch.row?.cells ?? []) {
      ctx.fillStyle = cell.color;
      ctx.strokeStyle = css('--stroke');
      ctx.beginPath(); ctx.roundRect(x(cell.from) + 1, PICTURE + AXIS + 4, x(cell.to) - x(cell.from) - 2, 14, 3); ctx.fill(); ctx.stroke();
    }
  };
  new ResizeObserver(paint).observe(scroller);
  // Stands where it was as soon as it is on the page, before anyone can swipe it.
  queueMicrotask(paint);
  // Off the page its place reads 0.
  note = () => { if (scale && scroller.isConnected) kept = { route: key, m: scroller.scrollLeft / scale }; };
  scroller.addEventListener('scroll', note);
  if (ch.row) card.append(el('div', 'along-row-label', `${ch.row.label}${ch.row.cells.length ? '' : ': none published on this route'}`));
  card.append(el('div', 'chart-caption along-caption', ch.caption));
  return card;
}
