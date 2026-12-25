// The Clouds card's pictures (Kaden, Dec 22 2026, the Round 10 board): the
// clouds over the pin through time, a slice through the pin in the direction
// picked, and the list of clouds overhead. Drawn from the forecast's share of sky at
// each height; the soft lumps are a pattern, as on the map.
import type { Card } from '../../layers/contract';
import { formatElevation } from '../../core/units/format';
import { axis, pickerButton, timeDot } from './cards-grid';
import { canvasBox, canvasFont, css, el } from './dom';

type Of<K extends Card['kind']> = Extract<Card, { kind: K }>;

/** A fixed time to count the clouds' pattern from. */
const SINCE = Date.UTC(2026, 0, 1);
/** Heights up to here take most of the picture; the high thin clouds above are pressed together (m). */
const KNEE = 6000;
const KNEE_AT = 0.8;
/** The most dots a sky is painted with before it is stretched. */
const MOST_DOTS = 100_000;
/** The night-blue sky, from its top to the ground, the ground's dark face and the line along its top: the route's picture has them too. */
export const SKY = ['rgb(22,31,43)', 'rgb(46,65,84)'] as const;
export const GROUND = '#1E2826';
export const RIDGE = 'rgba(214,224,234,0.85)';
/** The heights named up the side. */
const MARKS = [2000, 4000, 6000, 9000];

/** Where a height falls, 0 at the bottom to 1 at the top. */
export const riseOf = (z: number, top: number) => (z <= KNEE ? (z / KNEE) * KNEE_AT : KNEE_AT + ((z - KNEE) / (top - KNEE)) * (1 - KNEE_AT));
const heightAt = (r: number, top: number) => (r <= KNEE_AT ? (r / KNEE_AT) * KNEE : KNEE + ((r - KNEE_AT) / (1 - KNEE_AT)) * (top - KNEE));

// Smooth random numbers for the clouds' lumps, the same every time.
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  let f = x - i, g = y - j;
  f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g;
}
const lumps = (x: number, y: number) => noise(x, y) * 0.6 + noise(x * 2.1 + 5, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 9) * 0.12;

/** Between two values of a list, by position 0 to 1. */
export function at(list: readonly number[], p: number): number {
  const x = Math.min(list.length - 1, Math.max(0, p * list.length - 0.5));
  const i = Math.min(list.length - 2, Math.floor(x));
  if (list.length < 2) return list[0] ?? 0;
  return list[i]! * (1 - (x - i)) + list[i + 1]! * (x - i);
}

/**
 * The sky with its clouds, painted small and stretched smoothly: `cover(x, z)` is the share of sky at a place along
 * the bottom and a height. `shift` moves the clouds' lumps along (px), so a picture that slides carries them with it.
 */
export function paintSky(ctx: CanvasRenderingContext2D, w: number, h: number, top: number, unitPx: number, cover: (x: number, z: number) => number, shift = 0): void {
  // A long picture (a route) is painted a little coarser: it is soft either way, and stays quick on a phone.
  const px1 = Math.max(1.5, Math.sqrt((w * h) / MOST_DOTS));
  const W = Math.max(2, Math.round(w / px1)), HH = Math.max(2, Math.round(h / px1));
  const small = document.createElement('canvas');
  small.width = W; small.height = HH;
  const c = small.getContext('2d')!;
  const img = c.createImageData(W, HH);
  for (let j = 0; j < HH; j++) {
    const r = 1 - (j + 0.5) / HH;
    const z = heightAt(r, top);
    // The night-blue sky of the board, lighter towards the ground.
    const base = [22 + 24 * (1 - r), 31 + 34 * (1 - r), 43 + 41 * (1 - r)];
    const high = Math.min(1, Math.max(0, (z - 5200) / 1800));
    for (let i = 0; i < W; i++) {
      const v = cover((i + 0.5) / W, z);
      let a = 0, light = 0;
      if (v > 0.02) {
        const px = (i * px1 + shift) / unitPx, py = (j * px1) / unitPx;
        const n = high > 0.5 ? lumps(px * 0.35, py * 2.4 + 40) : lumps(px, py * 1.3);
        const need = 0.5 - 0.17 * Math.log(Math.min(0.999, v * 1.04) / Math.max(0.001, 1 - v * 1.04)) / 1.702;
        a = Math.min(1, Math.max(0, (n - need) / 0.12 + 0.5)) * Math.min(1, v / 0.3) * (1 - 0.6 * high);
        // Lighter where there is less cloud just above.
        light = 0.62 + 0.38 * (1 - cover((i + 0.5) / W, Math.min(top, z + 500))) + 0.12 * (n - 0.5);
      }
      const o = (j * W + i) * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = base[k]! * (1 - a) + [236, 240, 245][k]! * Math.min(1, light) * a;
      img.data[o + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, w, h);
}

/** Words on the picture, with a dark halo so they read over cloud. */
export function words(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, weight = 600, size = 12): void {
  ctx.font = canvasFont(weight, size, 'body');
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(11,14,18,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text, x, y);
}
/** The heights up the right side. */
export function heightMarks(ctx: CanvasRenderingContext2D, w: number, h: number, top: number): void {
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const z of MARKS) words(ctx, formatElevation(z), w - 6, h * (1 - riseOf(z, top)), 500);
  ctx.textAlign = 'left';
}

function section(title: string): HTMLElement {
  const card = el('div', 'card card-clouds');
  const head = el('div', 'card-head');
  head.append(el('span', 'card-title', title));
  card.append(head);
  return card;
}

export function renderCloudHeights(c: Of<'cloud-heights'>): HTMLElement {
  const card = section(c.title);
  const t0 = c.start.getTime(), span = c.end.getTime() - t0;
  const canvas = canvasBox('cloud-canvas grid-canvas', 190, (ctx, w, h) => {
    const last = c.steps[c.steps.length - 1];
    paintSky(ctx, w, h, c.top, 20, (x, z) => {
      const t = t0 + x * span;
      // Between the two steps around this time; nothing before the first or after the last.
      let k = -1;
      while (k + 1 < c.steps.length && c.steps[k + 1]!.time.getTime() <= t) k++;
      if (k < 0 || !last || t > last.time.getTime() + last.hours * 3_600_000) return 0;
      const a = c.steps[k]!, b = c.steps[k + 1] ?? a;
      const f = b === a ? 0 : (t - a.time.getTime()) / (b.time.getTime() - a.time.getTime());
      return at(a.cover, z / c.top) * (1 - f) + at(b.cover, z / c.top) * f;
      // The lumps belong to their hour, so the picture only slides as time moves (Kaden, Dec 24 2026).
    }, ((t0 - SINCE) / span) * w);
    heightMarks(ctx, w, h, c.top);
    if (c.pin !== null) {
      const y = Math.round(h * (1 - riseOf(c.pin, c.top))) + 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.textBaseline = 'middle';
      words(ctx, `Pin ${formatElevation(c.pin)}`, 8, y > h - 20 ? y - 10 : y + 11);
    }
    // The time shown, with the time line's orange dot.
    const x = ((c.cursor.getTime() - t0) / span) * w;
    ctx.fillStyle = css('--on-fill');
    ctx.fillRect(x - 0.75, 0, 1.5, h);
    timeDot(ctx, x, 9);
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Clouds over the pin by height, through time');
  card.append(canvas, axis(c.start, c.end, 0, 0));
  return card;
}

/** A cloud's name over its note, middled on x and kept inside the picture, clear of the heights at the right. */
export function cloudName(ctx: CanvasRenderingContext2D, name: string, note: string, x: number, y: number, w: number, h: number): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = canvasFont(600, 12, 'body');
  const tw = Math.max(ctx.measureText(name).width, ctx.measureText(note).width);
  const left = Math.min(w - tw - 64, Math.max(8, x - tw / 2)), at = Math.min(h - 22, Math.max(12, y));
  words(ctx, name, left, at - 6);
  words(ctx, note, left, at + 7, 500);
}

/** The side view's height; the clouds along the route have the same (px). */
export const SIDE_HEIGHT = 220;
export function renderCloudSide(c: Of<'cloud-side'>): HTMLElement {
  const card = section(c.title);
  card.querySelector('.card-head')!.append(pickerButton(c.picker));
  const canvas = canvasBox('cloud-canvas', SIDE_HEIGHT, (ctx, w, h) => {
    paintSky(ctx, w, h, c.top, 22, (x, z) => {
      const p = Math.min(c.columns.length - 1, Math.max(0, x * c.columns.length - 0.5));
      const i = Math.floor(p), a = c.columns[i]!, b = c.columns[i + 1] ?? a;
      return at(a, z / c.top) * (1 - (p - i)) + at(b, z / c.top) * (p - i);
    });
    if (c.ground) {
      const g = c.ground;
      const line = () => g.forEach((z, k) => { const x = (k / (g.length - 1)) * w, y = h * (1 - riseOf(Math.max(0, z), c.top)); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.beginPath(); line(); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
      ctx.fillStyle = GROUND;
      ctx.fill();
      ctx.beginPath(); line();
      ctx.strokeStyle = RIDGE;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    heightMarks(ctx, w, h, c.top);
    ctx.textBaseline = 'middle';
    for (const l of c.labels) cloudName(ctx, l.name, l.note, l.at * w, h * (1 - riseOf(l.height, c.top)), w, h);
    if (c.pin !== null) {
      const y = h * (1 - riseOf(c.pin, c.top)) - 4;
      ctx.beginPath(); ctx.arc(w / 2, y, 7, 0, 7); ctx.fillStyle = '#11151A'; ctx.fill();
      ctx.beginPath(); ctx.arc(w / 2, y, 4.5, 0, 7); ctx.fillStyle = '#FFFFFF'; ctx.fill();
      words(ctx, 'Pin', w / 2 + 12, y);
    }
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Clouds and ground ${c.direction} through the pin`);
  const ends = el('div', 'cloud-ends');
  ends.append(...c.ends.map((t) => el('span', '', t)));
  card.append(canvas, ends);
  return card;
}

/** A small picture of each kind's shape. */
const SHAPE: Record<Of<'cloud-list'>['rows'][number]['form'], (x: number, z: number) => number> = {
  streaks: (_x, z) => (z > 6600 && z < 8800 ? 0.55 : 0),
  dapples: (x, z) => (z > 2600 && z < 4300 ? 0.55 + 0.4 * Math.sin(x * 22) : 0),
  lumps: (x, z) => (z > 1300 && z < 3200 + 900 * Math.sin(x * 7) ? 0.95 : 0),
  sheet: (_x, z) => (z > 2000 && z < 3900 ? 1 : 0),
  tower: (x, z) => (z > 900 && z < 5600 && Math.abs(x - 0.5) < 0.2 + 0.1 * Math.sin(z / 600) ? 1 : 0),
};

export function renderCloudList(c: Of<'cloud-list'>): HTMLElement {
  const card = section(c.title);
  if (!c.rows.length) card.append(el('div', 'cloud-empty', c.empty));
  for (const r of c.rows) {
    const row = el('div', 'cloud-row');
    const pic = canvasBox('', 40, (ctx, w, h) => paintSky(ctx, w, h, 10_000, 7, SHAPE[r.form]));
    pic.setAttribute('aria-hidden', 'true');
    const mid = el('div');
    mid.append(el('span', 'cloud-name', r.name), el('span', 'cloud-high', r.heights));
    const right = el('div');
    right.append(el('span', 'cloud-cover', r.cover), el('span', 'cloud-thick', r.thickness));
    row.append(pic, mid, right);
    card.append(row);
  }
  return card;
}
