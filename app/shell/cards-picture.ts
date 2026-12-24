// The Summary's one picture (Kaden, Dec 24 2026: the first of five designs):
// lanes one under the other on the card's time line, so an hour is read
// straight down. The sky, temperature as a rounded line over its colours, the
// freezing level against the pin's height, rain and snow, wind with its
// arrows, and the avalanche danger of each band as issued.
import type { Bin, Card } from '../../layers/contract';
import { CLOUD_COLORS } from '../../core/clouds/clouds';
import { formatElevationNumber, unitLabel } from '../../core/units/format';
import tokens from '../../design/tokens.json';
import { drawArrow, drawZero, midnights } from './bars';
import { axis } from './cards-grid';
import { canvasBox, canvasFont, css, el } from './dom';
import { smoothLine, type Point } from './smooth';

type Picture = Extract<Card, { kind: 'picture' }>;

const H = 3_600_000;
/** Each lane's top and the part of it the drawing uses (px): its name stands in the first 18. */
const SKY = 34;
const TEMP = { top: 40, from: 78, to: 128 };
const FREEZE = { top: 142, from: 176, to: 218 };
const FALL = { top: 234, from: 268, to: 312 };
const WIND = { top: 328, arrows: 354, from: 382, to: 420 };
const DANGER = { top: 436, row: 22 };
/** The fewest degrees, metres and km/h a lane spans, so a steady day does not look wild. */
const LEAST = { temp: 6, freeze: 800 };

const SUN = tokens.data.layerChips.sun[0]!;
const CLOUD = new Path2D('M7 17.5a3.9 3.9 0 0 1-.4-7.8 5.4 5.4 0 0 1 10.4 1.1 3.4 3.4 0 0 1-.4 6.7z');
const MOON = new Path2D('M18.6 14.6A7.4 7.4 0 0 1 9.4 5.4a7.4 7.4 0 1 0 9.2 9.2z');
const RAYS = new Path2D('M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5');

/** The sky over a bar, 20 px wide, its middle at (cx, cy). `fall` is the bar's own colour of rain or snow. */
function drawSky(ctx: CanvasRenderingContext2D, form: Picture['sky'][number]['form'], cx: number, cy: number, fall: string) {
  const disc = (x: number, y: number, r: number, colour: string) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  const cloud = (dy: number, colour: string) => { ctx.save(); ctx.translate(0, dy); ctx.fillStyle = colour; ctx.fill(CLOUD); ctx.restore(); };
  ctx.save();
  ctx.translate(cx - 10, cy - 10);
  ctx.scale(20 / 24, 20 / 24);
  ctx.lineCap = 'round';
  if (form === 'sun') {
    disc(12, 12, 4.6, SUN);
    ctx.strokeStyle = SUN; ctx.lineWidth = 1.9; ctx.stroke(RAYS);
  } else if (form === 'moon') { ctx.fillStyle = css('--ink-3'); ctx.fill(MOON); }
  else if (form === 'sun-cloud') { disc(15.6, 7.6, 3.9, SUN); cloud(1.5, CLOUD_COLORS.mid); }
  else if (form === 'moon-cloud') { ctx.save(); ctx.translate(7.5, -1); ctx.scale(0.7, 0.7); ctx.fillStyle = css('--ink-3'); ctx.fill(MOON); ctx.restore(); cloud(1.5, CLOUD_COLORS.mid); }
  else if (form === 'cloud') cloud(0, CLOUD_COLORS.high);
  else {
    cloud(-3, CLOUD_COLORS.high);
    ctx.strokeStyle = fall; ctx.lineWidth = 2;
    const drop = (x: number) => { ctx.beginPath(); ctx.moveTo(x, 17.6); ctx.lineTo(x - 1.1, 21); ctx.stroke(); };
    for (const [k, x] of [8.4, 12.2, 16].entries()) if (form === 'rain' || (form === 'mixed' && k !== 1)) drop(x); else disc(x, 20, 1.4, fall);
  }
  ctx.restore();
}

/** What a screen reader says: the lanes and their spans. */
function words(c: Picture): string {
  const span = (b: Picture['wind'], unit: string) => { const l = (b?.bins ?? []).map((x) => x.label).filter(Boolean); return l.length ? `${l[0]} to ${l.at(-1)} ${unit}` : 'nothing'; };
  return `Temperature ${span(c.temperature, c.units.temperature)}, rain and snow ${span(c.precipitation, c.units.precipitation)}, wind ${span(c.wind, c.units.wind)}, first to last in this window`;
}

export function renderPicture(c: Picture): HTMLElement {
  const bands = c.danger?.rows ?? [];
  const bottom = bands.length ? DANGER.top + 20 + bands.length * DANGER.row : WIND.to;
  const line = bottom + 9;
  const card = el('section', 'card picture');
  const canvas = canvasBox('card-canvas picture-canvas', line + 9, (ctx, w) => {
    const span = c.end.getTime() - c.start.getTime();
    const x = (t: Date) => ((t.getTime() - c.start.getTime()) / span) * w;
    const slot = ((c.binHours * H) / span) * w, bw = Math.max(1, slot - Math.max(3, slot * 0.18));
    const mid = (b: Bin) => (x(b.start) + x(b.end)) / 2;
    const ink = css('--ink'), ink3 = css('--ink-3'), stroke = css('--stroke'), strong = css('--stroke-strong'), ground = css('--card');
    const text = (s: string, px: number, py: number, o: { colour?: string; size?: number; weight?: number; align?: CanvasTextAlign; family?: 'number' | 'body'; edge?: boolean } = {}) => {
      ctx.font = canvasFont(o.weight ?? 700, o.size ?? 13, o.family ?? 'number');
      ctx.textAlign = o.align ?? 'center';
      ctx.textBaseline = 'alphabetic';
      if (o.edge !== false) { ctx.strokeStyle = ground; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(s, px, py); }
      ctx.fillStyle = o.colour ?? ink;
      ctx.fillText(s, px, py);
    };
    const names: (() => void)[] = [];
    const lane = (name: string, top: number) => names.push(() => text(name, 0, top + 12, { colour: ink3, size: 12, weight: 600, align: 'left', family: 'body' }));
    /** Every second bar has its number, always the same ones, and the one the time is in. */
    const holds = (b: Bin) => c.cursor >= b.start && c.cursor < b.end;
    const said = (b: Bin) => holds(b) || (Math.round(b.start.getTime() / (c.binHours * H)) % 2 === 0 && Math.abs(mid(b) - x(c.cursor)) > slot * 1.6);
    const clamp = (px: number) => Math.min(w - 12, Math.max(12, px));

    // The hour looked at stands on a soft column; midnights part the days.
    const from = Math.floor((c.cursor.getTime() - (c.temperature?.bins[0]?.start ?? c.start).getTime()) / (c.binHours * H));
    const x0 = x(new Date((c.temperature?.bins[0]?.start ?? c.start).getTime() + from * c.binHours * H));
    ctx.fillStyle = css('--fill-control');
    ctx.beginPath(); ctx.roundRect(x0, 0, slot, bottom + 2, 7); ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 1;
    for (const m of midnights(c.start, c.end, w)) { ctx.beginPath(); ctx.moveTo(Math.round(m) + 0.5, 0); ctx.lineTo(Math.round(m) + 0.5, line - 3); ctx.stroke(); }

    const falls = c.precipitation?.bins ?? [];
    for (const k of c.sky) {
      const b = falls.find((f) => k.at >= f.start && k.at < f.end);
      drawSky(ctx, k.form, x(k.at), SKY / 2, b?.colorHi || ink3);
    }

    // Temperature: a rounded line through each bar's average, its colours under it.
    lane(`Temperature, ${c.units.temperature}`, TEMP.top);
    const temps = (c.temperature?.bins ?? []).filter((b) => b.avg !== undefined);
    if (temps.length > 1) {
      const all = temps.map((b) => b.avg!), lo0 = Math.min(...all), hi0 = Math.max(...all);
      const pad = Math.max(0, (LEAST.temp - (hi0 - lo0)) / 2), lo = lo0 - pad, hi = hi0 + pad;
      const pts: Point[] = temps.map((b) => ({ x: mid(b), y: TEMP.to - 8 - ((b.avg! - lo) / (hi - lo)) * (TEMP.to - 8 - TEMP.from) }));
      const fill = new Path2D();
      smoothLine(fill, pts);
      fill.lineTo(pts.at(-1)!.x, TEMP.to); fill.lineTo(pts[0]!.x, TEMP.to); fill.closePath();
      const g = ctx.createLinearGradient(pts[0]!.x, 0, pts.at(-1)!.x, 0);
      temps.forEach((b, k) => g.addColorStop(Math.min(1, Math.max(0, (pts[k]!.x - pts[0]!.x) / (pts.at(-1)!.x - pts[0]!.x))), b.colorHi));
      ctx.save(); ctx.globalAlpha = 0.6; ctx.fillStyle = g; ctx.fill(fill); ctx.restore();
      ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); smoothLine(ctx, pts); ctx.stroke();
      temps.forEach((b, k) => { if (said(b)) text(b.label, clamp(pts[k]!.x), pts[k]!.y - 7); });
    }

    // The freezing level, against the pin's height: the shaded part is below the pin.
    lane(`Freezing level, ${unitLabel('elevation')}`, FREEZE.top);
    const heights = c.freezing.flatMap((f) => (f.height === null ? [] : [f.height]));
    if (heights.length) {
      const lo0 = Math.min(c.pin, ...heights), hi0 = Math.max(c.pin, ...heights), pad = Math.max(100, (LEAST.freeze - (hi0 - lo0)) / 2);
      const lo = lo0 - pad, hi = hi0 + pad;
      const y = (z: number) => FREEZE.to - ((z - lo) / (hi - lo)) * (FREEZE.to - FREEZE.from);
      ctx.save();
      ctx.globalAlpha = 0.55; ctx.fillStyle = css('--fill-control');
      ctx.fillRect(0, y(c.pin), w, FREEZE.to + 4 - y(c.pin));
      ctx.restore();
      const parts: Point[][] = [[]];
      for (const f of c.freezing) if (f.height === null) { if (parts.at(-1)!.length) parts.push([]); } else parts.at(-1)!.push({ x: x(f.at), y: y(f.height) });
      ctx.save();
      ctx.strokeStyle = css('--ink-2'); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.setLineDash([3, 4]);
      ctx.beginPath(); for (const p of parts) smoothLine(ctx, p); ctx.stroke();
      ctx.restore();
      text('Pin', w - 2, Math.min(FREEZE.to + 1, y(c.pin) + 13), { colour: ink3, size: 12, weight: 600, align: 'right', family: 'body' });
      // Its number at the time looked at, and at its highest and lowest where there is room.
      const shown: number[] = [];
      const level = c.freezing.filter((f): f is { at: Date; height: number } => f.height !== null && x(f.at) > 0 && x(f.at) < w);
      const near = level.reduce((a, f) => (Math.abs(f.at.getTime() - c.cursor.getTime()) < Math.abs(a.at.getTime() - c.cursor.getTime()) ? f : a), level[0]!);
      const highest = level.reduce((a, f) => (f.height > a.height ? f : a), level[0]!), lowest = level.reduce((a, f) => (f.height < a.height ? f : a), level[0]!);
      for (const f of level.length ? [near, highest, lowest] : []) {
        const px = Math.min(w - 20, Math.max(20, x(f.at)));
        if (shown.some((q) => Math.abs(q - px) < 52)) continue;
        shown.push(px);
        text(formatElevationNumber(Math.max(0, Math.round(f.height / 50) * 50)), px, y(f.height) - 6);
      }
    }

    const bars = (list: readonly Bin[], value: (b: Bin) => number, colour: (b: Bin) => string, top: number, y0: number, y1: number, every: boolean) => {
      for (const b of list) {
        const v = value(b);
        if (!Number.isFinite(v)) continue;
        const left = mid(b) - bw / 2;
        if (v <= 0) { drawZero(ctx, left, y1, bw); continue; }
        const tall = Math.max(4, (v / top) * (y1 - y0));
        ctx.fillStyle = colour(b);
        ctx.beginPath(); ctx.roundRect(left, y1 - tall, bw, tall, Math.min(4, bw / 3, tall / 2)); ctx.fill();
        if (b.label && (every || said(b))) text(b.label, mid(b), y1 - tall - 4, { size: 12 });
      }
    };
    lane(`Rain and snow, ${c.units.precipitation}`, FALL.top);
    if (c.precipitation) bars(falls, (b) => b.hi, (b) => b.colorHi, c.precipitation.max, FALL.from, FALL.to, true);

    lane(`Wind, ${c.units.wind}`, WIND.top);
    const winds = c.wind?.bins ?? [];
    bars(winds, (b) => b.avg ?? NaN, (b) => b.colorLo, Math.max(20, ...winds.map((b) => b.avg ?? 0)), WIND.from, WIND.to, false);
    winds.forEach((b, k) => { const d = c.wind?.arrows?.[k]; if (d !== undefined && Number.isFinite(d)) drawArrow(ctx, mid(b), WIND.arrows, d, holds(b) ? ink : ink3, 5, ground); });

    // Avalanche danger as issued: a row per band, a cell per day.
    if (bands.length && c.danger) {
      lane('Avalanche danger, as issued', DANGER.top);
      bands.forEach((row, r) => {
        const y = DANGER.top + 18 + r * DANGER.row;
        c.danger!.days.forEach((day, k) => {
          const cell = row.cells[k];
          if (!day.from || !cell) return;
          const a = Math.max(0, x(day.from)), b = Math.min(w, x(new Date(day.from.getTime() + 24 * H)));
          if (b - a < 6) return;
          ctx.save();
          ctx.fillStyle = cell.color;
          ctx.beginPath(); ctx.roundRect(a + 1, y, b - a - 2, DANGER.row - 3, 6); ctx.fill();
          ctx.clip();
          const long = `${row.band}: ${cell.text} ${cell.name}`, short = `${cell.text} ${cell.name}`;
          ctx.font = canvasFont(700, 12);
          const said = [long, short, cell.text].find((s) => ctx.measureText(s).width < b - a - 8);
          if (said) text(said, (a + b) / 2, y + 14, { size: 12, colour: cell.ink, edge: false });
          ctx.restore();
        });
      });
    }

    // What has passed steps back, but for the hour looked at and the ratings (their colours are the issuer's).
    const past = Math.min(w, x(c.now));
    if (past > 0) { ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = ground; ctx.fillRect(0, 0, Math.min(past, x0), WIND.to + 2); ctx.restore(); }
    // The lanes' names stand over all of it, clear of the hours that have passed.
    for (const name of names) name();

    // The time line and the time looked at.
    ctx.strokeStyle = strong; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1, line); ctx.lineTo(w - 1, line); ctx.stroke();
    ctx.fillStyle = css('--accent'); ctx.strokeStyle = ground; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x(c.cursor), line, 7, 0, 7); ctx.fill(); ctx.stroke();
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', words(c));
  card.append(canvas, axis(c.start, c.end, 0, 0));
  if (c.danger?.note) card.append(el('span', 'danger-note', c.danger.note));
  return card;
}
