// The picture of each hike on its cards: the mountain in 3D with the route on
// it (Routes). Drawn on the phone from the same terrain tiles as the map
// (core/routes/picture.ts), one at a time and only while its card is on
// screen, then kept for as long as the app is open. Until it is drawn, or
// where the terrain cannot be read, the card shows the route's outline.
import { bandsAt } from '../../core/elevation/bands';
import { mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import type { LngLat } from '../../core/routes/join';
import type { Palette, Picture, Rgb } from '../../core/routes/picture';
import { elevationMosaic } from '../map/elevation';
import { groundSnow } from '../map/snow';
import { TERRAIN, TOWN } from '../map/terrain-colours';
import { townPieces } from '../map/town-tiles';
import { skyFor } from '../map/atmosphere';
import { css, el } from '../shell/dom';
import { colorToken, type Theme } from '../theme/tokens';
import { pictureFrom, type PictureAnswer, type PictureAsk } from './picture-worker';

/** How many pictures are kept: a full list and the trips, a few megabytes. */
const KEPT = 40;
/** The ground read on every side of the route's middle, in route-widths, and at least this far (km). */
const AROUND = 5;
const LEAST_KM = 7;
/** Routes wider than this are drawn from the next coarser terrain (km). */
const WIDE_KM = 9;

const rgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

function palette(theme: Theme): Palette {
  const sky = skyFor(null, theme);
  // On dark the picture is dimmed with the map, not turned into another one.
  const ground = (hex: string): Rgb => { const k = theme === 'dark' ? 0.72 : 1; const c = rgb(hex); return [c[0] * k, c[1] * k, c[2] * k]; };
  return {
    forest: ground(TERRAIN.forest.colour), treeline: ground(TERRAIN.treeline.colour), alpine: ground(TERRAIN.alpine.colour),
    snow: ground('#F4F8FB'), water: ground(colorToken('water', 'light')), town: ground(TOWN.light.works), sky: rgb(sky['sky-color']), haze: rgb(sky['horizon-color']),
  };
}

interface Ask { key: string; line: readonly LngLat[]; theme: Theme; width: number; height: number; canvas: HTMLCanvasElement; done: boolean }

const kept = new Map<string, Ask>();
const waiting: Ask[] = [];
const askOf = new WeakMap<Element, Ask>();
let drawing = false;

/** A picture is drawn when its card is on screen or about to slide in. */
const near = new IntersectionObserver((seen) => {
  for (const s of seen) {
    const a = askOf.get(s.target);
    if (!s.isIntersecting || !a) continue;
    near.unobserve(s.target);
    if (!a.done && !waiting.includes(a)) waiting.push(a);
  }
  void work();
}, { rootMargin: '300px' });

/** The route's outline, north up, until its mountain is drawn. */
function outline(a: Ask): void {
  const { canvas, line, width: W, height: H } = a;
  const g = canvas.getContext('2d')!;
  g.fillStyle = css('--fill-control');
  g.fillRect(0, 0, W, H);
  if (line.length < 2) return;
  const kx = Math.cos((line[0]![1] * Math.PI) / 180), pad = W * 0.16;
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  for (const [x, y] of line) { w = Math.min(w, x * kx); e = Math.max(e, x * kx); s = Math.min(s, y); n = Math.max(n, y); }
  const k = Math.min((W - 2 * pad) / Math.max(1e-9, e - w), (H - 2 * pad) / Math.max(1e-9, n - s));
  const ox = (W - (e - w) * k) / 2, oy = (H - (n - s) * k) / 2;
  stroke(g, line.map(([x, y]) => ({ x: ox + (x * kx - w) * k, y: oy + (n - y) * k, seen: true })), W);
}

/** The route's line: orange on a white edge, faint where the ground in front hides it. */
function stroke(g: CanvasRenderingContext2D, points: readonly { x: number; y: number; seen: boolean }[], width: number): void {
  // As wide on every size of picture as on the map: 3 points of a picture drawn at twice its size on screen.
  const w = Math.min(7, Math.max(5, width / 60));
  g.lineCap = g.lineJoin = 'round';
  for (const [colour, wide, faint] of [[css('--on-fill'), w + 4, 0.25], [css('--accent'), w, 0.4]] as const) {
    g.strokeStyle = colour;
    g.lineWidth = wide;
    for (const seen of [false, true]) {
      g.globalAlpha = seen ? 1 : faint;
      g.beginPath();
      points.forEach((p, i) => {
        const q = points[i - 1];
        if (!q || (p.seen && q.seen) !== seen) return;
        g.moveTo(q.x, q.y);
        g.lineTo(p.x, p.y);
      });
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

let worker: Worker | null = null;
let asked = 0;
const answers = new Map<number, { done: (p: Picture) => void; failed: (e: Error) => void }>();

function start(): Worker {
  const w = new Worker(new URL('./picture-worker.ts', import.meta.url), { type: 'module', name: 'hike-pictures' });
  w.onmessage = ({ data: m }: MessageEvent<PictureAnswer>) => {
    const asker = answers.get(m.id);
    answers.delete(m.id);
    if ('error' in m) asker?.failed(new Error(m.error)); else asker?.done(m.picture);
  };
  // The worker did not load (the app was updated meanwhile): nothing is left waiting, and the next picture starts another.
  w.onerror = () => {
    if (worker === w) worker = null;
    w.terminate();
    for (const x of answers.values()) x.failed(new Error('the pictures’ worker stopped'));
    answers.clear();
  };
  return w;
}

/** Drawn in the worker; on the page only where a browser cannot draw in one. */
function drawn(ask: PictureAsk): Promise<Picture> {
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return Promise.resolve(pictureFrom(ask));
  worker ??= start();
  const id = ++asked, to = worker;
  // The map's pieces are this picture's own copies and are handed over; the heights may be read by others too.
  return new Promise((done, failed) => { answers.set(id, { done, failed }); to.postMessage({ id, ...ask }, [...(ask.land?.cover ?? []), ...(ask.land?.near ?? [])].map((p) => p.data)); });
}

async function draw(a: Ask): Promise<void> {
  const { line } = a;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of line) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const lng = (w + e) / 2, lat = (s + n) / 2, kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const wide = Math.max((e - w) * kx, (n - s) * 111.32);
  const zoom = wide > 2 * WIDE_KM ? 9 : wide > WIDE_KM ? 10 : 11;
  const half = Math.max(LEAST_KM, (wide / 2) * AROUND);
  const m = await elevationMosaic([lng - half / kx, lat - half / 111.32, lng + half / kx, lat + half / 111.32], zoom);
  const [x0, y0, x1, y1] = m.merc;
  const bands = bandsAt(lat, lng);
  const cell = metresPerPoint(Math.log2(m.width / 512 / (x1 - x0)), lat);
  const got = await drawn({
    scene: {
      ground: { width: m.width, height: m.height, data: m.data, cell },
      route: line.map(([x, y]) => ({ x: ((mercX(x) - x0) / (x1 - x0)) * m.width - 0.5, y: ((mercY(y) - y0) / (y1 - y0)) * m.height - 0.5 })),
      forestTop: bands.alpineBottom - 150, alpineFrom: bands.alpineBottom,
      snowFrom: groundSnow.now(),
      palette: palette(a.theme),
    },
    merc: m.merc, land: await townPieces(m.merc).catch(() => null), width: a.width, height: a.height,
  });
  const g = a.canvas.getContext('2d')!;
  g.putImageData(new ImageData(got.pixels as Uint8ClampedArray<ArrayBuffer>, a.width, a.height), 0, 0);
  stroke(g, got.route, a.width);
  a.done = true;
  a.canvas.dataset.drawn = 'true';
}

/** Draws what is waiting, one at a time; a card that has gone by its turn is asked for again when it comes back. */
async function work(): Promise<void> {
  if (drawing) return;
  drawing = true;
  for (let a = waiting.shift(); a; a = waiting.shift()) {
    if (!a.canvas.isConnected) { kept.delete(a.key); continue; }
    try { await draw(a); } catch (err) { console.warn('the picture of this hike could not be drawn', err); kept.delete(a.key); }
    // Room for a finger between two pictures.
    await new Promise((r) => setTimeout(r, 30));
  }
  drawing = false;
}

/** The hike's picture, `width` by `height` points; the same one each time it is asked for. */
export function pictureOf(line: readonly LngLat[], theme: Theme, width: number, height: number): HTMLCanvasElement {
  const a = line[0] ?? [0, 0], b = line[line.length - 1] ?? a;
  const key = `${width}x${height}|${theme}|${line.length}|${a.map((v) => v.toFixed(4)).join()}|${b.map((v) => v.toFixed(4)).join()}`;
  const have = kept.get(key);
  if (have) {
    kept.delete(key);
    kept.set(key, have);
    if (!have.done) near.observe(have.canvas);
    return have.canvas;
  }
  const canvas = el('canvas', 'hike-picture');
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.setAttribute('aria-hidden', 'true');
  const ask: Ask = { key, line, theme, width: canvas.width, height: canvas.height, canvas, done: false };
  outline(ask);
  kept.set(key, ask);
  askOf.set(canvas, ask);
  near.observe(canvas);
  while (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return canvas;
}
