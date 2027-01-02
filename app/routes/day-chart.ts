// "Your day" on a trip's page (Routes): the walk drawn as a mountain over the
// clock, coloured inside by what the chosen layer says at each height and
// hour. The part walked by the dot's time is orange, the rest grey; dragging
// anywhere on it moves the dot. The colours blend from hour to hour because it
// is a picture; the numbers beside it are the forecast's own steps.
import { rampColor, tokenRamp } from '../../core/color/ramp';
import { precipColour } from '../../core/precip/colours';
import { freezingAt } from '../../core/temperature/profile';
import { grades } from '../../core/routes/route';
import { fallAt, fallStepAt, stepAt, tempAt, windAt } from '../../core/routes/weather';
import { sampleAt } from '../../core/routes/day';
import { formatClock, formatDegrees, formatElevation, formatHourOfDay, formatSpeed } from '../../core/units/format';
import { dayStart, hoursOfStep } from '../../core/time/window';
import tokens from '../../design/tokens.json';
import { canvasBox, canvasFont, css, el } from '../shell/dom';
import { smoothLine, type Point } from '../shell/smooth';
import type { LightAlong } from '../../core/routes/light';
import type { Light } from '../../core/sun/shade';
import { LIGHT_KEY, LIGHT_NAME, lightColour } from './light-colour';
import { SLOPE_FROM, SLOPE_STOPS, slopeColour, themeNow } from './slope';
import type { TripView } from './views';

export type DayLook = 'temperature' | 'wind' | 'precipitation' | 'sun' | 'avalanche' | 'slope';

const HOUR = 3_600_000;
const TALL = 214;
/** From the top: the time bubble, then the mountain, then the strip its foot stands on, then the hours. */
const TOP = 46, FOOT = 180, BASE = 190;
/** The clock shown before the start and after the end of the walk (hours). */
const AROUND = 0.75;
const BUBBLE = { width: 74, height: 26 };

type Rgb = readonly number[];
const TEMP = tokenRamp(tokens.data.temperature);
const WIND = tokenRamp(tokens.data.wind);
export const tempColour = (c: number): string => toCss(rampColor(TEMP, c));
export const windColour = (kmh: number): string => toCss(rampColor(WIND, kmh));
const toCss = (c: Rgb) => `rgb(${c[0]},${c[1]},${c[2]})`;

const parsed = new Map<string, Rgb>();
/** The numbers of a colour written "#rrggbb" or "rgb(r,g,b)". */
function rgb(c: string): Rgb {
  let v = parsed.get(c);
  if (!v) {
    const h = /^#([0-9a-f]{6})$/i.exec(c);
    v = h ? [0, 2, 4].map((k) => parseInt(h[1]!.slice(k, k + 2), 16)) : (c.match(/\d+/g) ?? ['0', '0', '0']).map(Number);
    parsed.set(c, v);
  }
  return v;
}

/** The colour inside the mountain at a height and time, or null for the quiet fill. */
function colourAt(v: TripView, look: DayLook): (z: number, t: number) => Rgb | null {
  if (look === 'avalanche') return (z, t) => { const d = v.danger(z, new Date(t)); return d ? rgb(d.colour) : null; };
  const w = v.weather;
  if (!w || look === 'slope') return () => null;
  const { series: s, ground } = w;
  /** Between the step holding the time and the next one, by how far along it is. */
  const between = (t: number, f: (i: number) => number) => {
    const i = stepAt(s, new Date(t));
    if (i < 0) return NaN;
    const a = f(i), t0 = s.times[i]!.getTime(), t1 = s.times[i + 1]?.getTime();
    if (t1 === undefined || t <= t0) return a;
    const b = f(i + 1);
    return Number.isFinite(b) ? a + ((b - a) * (t - t0)) / (t1 - t0) : a;
  };
  if (look === 'temperature') return (z, t) => { const x = between(t, (i) => tempAt(s, i, z)); return Number.isFinite(x) ? rampColor(TEMP, x) : null; };
  if (look === 'wind') return (z, t) => { const x = between(t, (i) => windAt(s, i, z, ground).speed); return Number.isFinite(x) ? rampColor(WIND, x) : null; };
  return (z, t) => {
    const i = fallStepAt(s, new Date(t));
    if (i < 0) return null;
    const f = fallAt(s, i, z, v.weather?.ratio), rate = f.mm / hoursOfStep(s, i);
    return Number.isFinite(rate) && rate >= 0.1 ? rgb(precipColour(f.type, rate)) : null;
  };
}

/** The colours' meaning under the chart. */
export function chartLegend(v: TripView, look: DayLook): [colour: string, words: string][] {
  if (look === 'temperature') return [-12, -6, -3, 0, 3, 8].map((c) => [tempColour(c), formatDegrees(c, false)]);
  if (look === 'wind') return [0, 10, 25, 40, 60].map((k, n, all) => [windColour(k), `${formatSpeed(k, n === all.length - 1)}${n === all.length - 1 ? '+' : ''}`]);
  if (look === 'precipitation') return [[precipColour('rain', 1), 'Rain'], [precipColour('mixed', 1), 'Mixed'], [precipColour('snow', 1), 'Snow']];
  if (look === 'sun') return LIGHT_KEY.map((l) => [lightColour(l) ?? css('--fill-control'), LIGHT_NAME[l]]);
  if (look === 'slope') return SLOPE_STOPS.map((g, k) => [slopeColour(g, themeNow())!, `${g}%${k === SLOPE_STOPS.length - 1 ? '+' : ''}`]);
  const seen = new Map<string, string>();
  for (let i = 0; i < v.route.samples.length; i += 10) {
    const d = v.danger(v.route.samples[i]!.e, new Date(v.start.getTime() + v.route.hours[i]! * HOUR));
    if (d) seen.set(d.colour, d.words);
  }
  return [...seen];
}

export interface DayChart { box: HTMLElement; /** `light`: where the sun reaches, once it is known. */ draw(look: DayLook, dot: number, light: LightAlong | null): void }

/** The chart; `move` hears the dot's hours from the start while a finger drags it, and once more when it lets go. */
export function dayChart(v: TripView, move: (hours: number, done: boolean) => void): DayChart {
  const { route: r } = v;
  const total = r.hours.at(-1)!;
  const start = v.start.getTime(), from = start - AROUND * HOUR, to = start + (total + AROUND) * HOUR;
  const span = Math.max(1, r.totals.hi - r.totals.lo);
  const y = (e: number) => FOOT - ((e - r.totals.lo) / span) * (FOOT - TOP - 12);
  const heightAt = (py: number) => r.totals.lo + ((FOOT - py) / (FOOT - TOP - 12)) * span;
  const xOf = (w: number) => (t: number) => ((t - from) / (to - from)) * w;
  const steep = grades(r.samples, 100);
  let look: DayLook = 'temperature', dot = v.dot, light: LightAlong | null = null;

  /** The colours at every few points, drawn once for each look and size, then stretched smoothly. */
  let made: { key: string; canvas: HTMLCanvasElement } | null = null;
  const inside = (w: number) => {
    const key = `${look}|${w}`;
    if (made?.key === key) return made.canvas;
    const nx = Math.ceil(w / 5), ny = Math.ceil((BASE - TOP) / 5);
    const c = document.createElement('canvas');
    c.width = nx;
    c.height = ny;
    const g = c.getContext('2d')!, img = g.createImageData(nx, ny), at = colourAt(v, look);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const p = at(heightAt(TOP + ((j + 0.5) / ny) * (BASE - TOP)), from + ((i + 0.5) / nx) * (to - from));
      if (p) img.data.set([p[0]!, p[1]!, p[2]!, 255], (j * nx + i) * 4);
    }
    g.putImageData(img, 0, 0);
    made = { key, canvas: c };
    return c;
  };

  /** What the sun does where the walker is then, across the chart: it says nothing about other heights. Worked out once for a size. */
  let spans: { w: number; along: LightAlong; list: { from: number; to: number; light: Light }[] } | null = null;
  const sunny = (w: number, along: LightAlong) => {
    if (spans?.w === w && spans.along === along) return spans.list;
    const list: { from: number; to: number; light: Light }[] = [], walk = { samples: r.samples, hours: r.hours, start: v.start };
    for (let k = 0; k < w; k += 2) {
      const t = new Date(from + ((k + 1) / w) * (to - from)), now = along(sampleAt(walk, t), t), last = list.at(-1);
      if (last?.light === now) last.to = k + 2; else list.push({ from: k, to: k + 2, light: now });
    }
    spans = { w, along, list };
    return list;
  };

  const canvas = canvasBox('day-canvas', TALL, (g, w) => {
    const x = xOf(w);
    const step = Math.max(1, Math.floor(r.samples.length / 400));
    const ids: number[] = [];
    for (let i = 0; i < r.samples.length; i += step) ids.push(i);
    if (ids.at(-1) !== r.samples.length - 1) ids.push(r.samples.length - 1);
    const px = (i: number) => x(start + r.hours[i]! * HOUR), py = (i: number) => y(r.samples[i]!.e);
    const shape = new Path2D();
    shape.moveTo(0, BASE);
    shape.lineTo(0, FOOT);
    shape.lineTo(px(0), FOOT);
    ids.forEach((i) => shape.lineTo(px(i), py(i)));
    shape.lineTo(px(r.samples.length - 1), FOOT);
    shape.lineTo(w, FOOT);
    shape.lineTo(w, BASE);
    shape.closePath();
    g.save();
    g.clip(shape);
    g.fillStyle = css('--fill-control');
    g.fillRect(0, 0, w, TALL);
    g.imageSmoothingEnabled = look !== 'avalanche';
    g.imageSmoothingQuality = 'high';
    if (look === 'slope') {
      const theme = themeNow();
      for (let k = 1; k < ids.length; k++) {
        const grade = steep[ids[k]!]!, colour = slopeColour(grade, theme);
        if (!colour || grade < SLOPE_FROM) continue;
        g.fillStyle = colour;
        g.fillRect(px(ids[k - 1]!), 0, px(ids[k]!) - px(ids[k - 1]!) + 0.6, BASE);
      }
    } else if (look === 'sun') {
      for (const s of light ? sunny(w, light) : []) {
        const c = lightColour(s.light);
        if (!c) continue;
        g.fillStyle = c;
        g.fillRect(s.from, 0, s.to - s.from, BASE);
      }
    } else g.drawImage(inside(w), 0, TOP, w, BASE - TOP);
    g.restore();

    // The freezing level, where it crosses the mountain's heights; its name goes on last, over everything.
    let freezing: (Point & { z: number })[] = [];
    const s = v.weather?.series;
    if (look === 'temperature' && s) {
      g.setLineDash([3, 4]);
      g.lineWidth = 1.5;
      g.strokeStyle = css('--ink-2');
      const level: (Point & { z: number })[] = [];
      for (let i = 0; i < s.times.length; i++) {
        const t = s.times[i]!.getTime(), z = freezingAt(s, i);
        if (t >= from - 6 * HOUR && t <= to + 6 * HOUR && z !== null) level.push({ x: x(t), y: y(z), z });
      }
      g.save();
      g.beginPath();
      g.rect(0, TOP, w, BASE - TOP);
      g.clip();
      g.beginPath();
      smoothLine(g, level);
      g.stroke();
      g.restore();
      g.setLineDash([]);
      freezing = level;
    }

    // The way walked by the dot's time, and the way still to go.
    const now = sampleAt({ samples: r.samples, hours: r.hours, start: v.start }, new Date(start + dot * HOUR));
    const dx = x(start + dot * HOUR), dy = y(r.samples[now]!.e);
    g.lineJoin = g.lineCap = 'round';
    for (const [colour, wide, part] of [[css('--ink-3'), 2, ids.filter((i) => i >= now)], [css('--accent'), 3.5, ids.filter((i) => i <= now)]] as const) {
      g.strokeStyle = colour;
      g.lineWidth = wide;
      g.beginPath();
      if (part.length && part[0]! >= now) g.moveTo(dx, dy);
      part.forEach((i, k) => (k || part[0]! >= now ? g.lineTo(px(i), py(i)) : g.moveTo(px(i), py(i))));
      if (part.length && part.at(-1)! <= now) g.lineTo(dx, dy);
      g.stroke();
    }

    // What the dashed line is, at the side of the chart the walk is furthest below.
    const named = freezing.filter((p) => p.x > 8 && p.x < w - 8 && p.y > TOP + 4 && p.y < BASE - 6);
    const end = [named[0], named.at(-1)].reduce((a, b) => (a && b && Math.abs(b.x - dx) > Math.abs(a.x - dx) ? b : a));
    if (end) {
      const left = end.x < w / 2, above = end.y > TOP + 22;
      g.font = canvasFont(600, 12, 'body');
      g.textAlign = left ? 'left' : 'right';
      g.lineWidth = 3;
      g.strokeStyle = css('--card');
      g.fillStyle = css('--ink-2');
      const words = `Freezing level ${formatElevation(Math.round(end.z / 50) * 50)}`, at = [left ? 10 : w - 10, end.y + (above ? -7 : 16)] as const;
      g.strokeText(words, ...at);
      g.fillText(words, ...at);
    }

    // The hours.
    g.font = canvasFont(500, 12, 'body');
    g.fillStyle = css('--ink-3');
    g.textAlign = 'center';
    const every = [1, 2, 3, 4, 6, 12].find((h) => (h * HOUR * w) / (to - from) >= 42) ?? 24;
    const midnight = dayStart(v.start).getTime();
    for (let h = 0; h < 72; h += every) {
      const t = midnight + h * HOUR, tx = x(t);
      if (tx < 14 || tx > w - 14) continue;
      const clock = formatHourOfDay(new Date(t)), hour = clock % 12 || 12;
      g.fillText(tx - 14 < (every * HOUR * w) / (to - from) || clock % 12 === 0 ? `${hour} ${clock < 12 ? 'AM' : 'PM'}` : String(hour), tx, TALL - 7);
    }

    // The dot on its needle, and its time.
    g.strokeStyle = css('--ink');
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(dx, 20);
    g.lineTo(dx, BASE);
    g.stroke();
    const bx = Math.min(w - BUBBLE.width - 6, Math.max(6, dx - BUBBLE.width / 2));
    g.fillStyle = css('--ink');
    g.beginPath();
    g.roundRect(bx, 6, BUBBLE.width, BUBBLE.height, BUBBLE.height / 2);
    g.fill();
    g.fillStyle = css('--on-ink');
    g.font = canvasFont(700, 14);
    g.textBaseline = 'middle';
    g.fillText(formatClock(new Date(start + dot * HOUR)), bx + BUBBLE.width / 2, 6 + BUBBLE.height / 2 + 1);
    g.beginPath();
    g.arc(dx, dy, 8.5, 0, 7);
    g.fillStyle = css('--accent');
    g.fill();
    g.strokeStyle = css('--on-fill');
    g.lineWidth = 3;
    g.stroke();
  });

  const box = el('div', 'day-chart route-graph');
  box.setAttribute('role', 'slider');
  box.tabIndex = 0;
  box.setAttribute('aria-label', 'Your day. Drag to see any time of the walk.');
  box.setAttribute('aria-valuemin', '0');
  box.setAttribute('aria-valuemax', String(Math.round(total * 60)));
  box.append(canvas);
  const hoursAt = (clientX: number) => {
    const b = canvas.getBoundingClientRect();
    const t = from + ((clientX - b.left) / Math.max(1, b.width)) * (to - from);
    return Math.min(total, Math.max(0, (t - start) / HOUR));
  };
  // A sideways drag moves the dot, and so does a tap; up and down scrolls the page and leaves the dot be.
  let held = false, moving = false, x0 = 0;
  box.addEventListener('pointerdown', (e) => { held = true; moving = false; x0 = e.clientX; });
  box.addEventListener('pointermove', (e) => {
    if (!held || (!moving && Math.abs(e.clientX - x0) < 6)) return;
    if (!moving) { moving = true; box.setPointerCapture(e.pointerId); }
    move(hoursAt(e.clientX), false);
  });
  box.addEventListener('pointerup', (e) => { if (held) { held = false; move(hoursAt(e.clientX), true); } });
  box.addEventListener('pointercancel', () => { if (held && moving) move(dot, true); held = false; });
  box.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' ? 0.25 : e.key === 'ArrowLeft' ? -0.25 : 0;
    if (by) { e.preventDefault(); move(Math.min(total, Math.max(0, dot + by)), true); }
  });
  return {
    box,
    draw(l, d, sun) {
      look = l;
      light = sun;
      dot = d;
      box.setAttribute('aria-valuenow', String(Math.round(d * 60)));
      box.setAttribute('aria-valuetext', formatClock(new Date(start + d * HOUR)));
      canvas.dispatchEvent(new Event('repaint'));
    },
  };
}

/** The small mountain on a day card: the walk's shape, coloured by the temperature at the hours it is walked. */
export function smallMountain(v: TripView, start: Date): HTMLCanvasElement {
  const { route: r } = v;
  const at = colourAt(v, 'temperature');
  const total = r.hours.at(-1)! || 1, span = Math.max(1, r.totals.hi - r.totals.lo);
  return canvasBox('day-mountain', 58, (g, w, h) => {
    const top = 6, foot = h - 8, pad = 9;
    const x = (hrs: number) => pad + (hrs / total) * (w - 2 * pad), y = (e: number) => foot - ((e - r.totals.lo) / span) * (foot - top);
    const step = Math.max(1, Math.floor(r.samples.length / 80));
    const line = new Path2D(), area = new Path2D();
    area.moveTo(0, h);
    area.lineTo(0, foot);
    for (let i = 0; i < r.samples.length; i += step) {
      const p = [x(r.hours[i]!), y(r.samples[i]!.e)] as const;
      area.lineTo(...p);
      if (i) line.lineTo(...p); else line.moveTo(...p);
    }
    area.lineTo(x(total), foot);
    area.lineTo(w, foot);
    area.lineTo(w, h);
    area.closePath();
    // One column of colours at the hour the top is reached is enough at this size.
    const mid = start.getTime() + (total / 2) * HOUR;
    const fill = g.createLinearGradient(0, top, 0, h);
    for (let k = 0; k <= 6; k++) {
      const c = at(r.totals.hi - (span * k) / 6, mid);
      fill.addColorStop(k / 6, c ? toCss(c) : css('--fill-control'));
    }
    g.fillStyle = fill;
    g.fill(area);
    g.strokeStyle = css('--accent');
    g.lineWidth = 2.5;
    g.lineJoin = g.lineCap = 'round';
    g.stroke(line);
  });
}
