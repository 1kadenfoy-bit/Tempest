// The route card (Routes layer, Kaden's concept E, Dec 12 2026): in the sheet's
// lower part, in place of the time bar. Before a trail is picked it says how to
// pick one; once picked it shows the name, distance, climb, descent and time,
// the elevation graph of the whole trip with arrival times at the key points,
// a card per key point, the start time and the pace.
//
// Not this round (concept E had them): the temperature at each key point, the
// slope colours under the graph (they need colours in the design tokens), and
// the Save offline and Edit buttons (a button appears only when it works).
import { formatClock, formatDistance, formatDuration, formatElevation } from '../../core/units/format';
import { METHOD, PACE_LABEL, type Activity, type KeyPoint, type Pace, type Sample, type Shape, type Totals } from '../../core/routes/route';
import './routes.css';

export interface CardRoute {
  name: string;
  activity: Activity;
  shape: Shape;
  samples: Sample[];
  totals: Totals;
  keys: KeyPoint[];
  /** Hours from the start to each sample, at the pace chosen. */
  hours: number[];
}

export type CardView =
  | { kind: 'empty'; zoomIn: boolean }
  | { kind: 'busy'; name: string }
  | { kind: 'failed'; text: string }
  | { kind: 'route'; route: CardRoute; start: Date; pace: Pace; at: number | null; canEarlier: boolean; canLater: boolean };

export interface CardCalls {
  close(): void;
  earlier(): void;
  later(): void;
  pace(p: Pace): void;
  /** The finger on the graph: a sample's index, or null when it lifts. */
  scrub(i: number | null): void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Graph height and its parts, from concept E: flags above, the axis line, km labels under it. */
const H = 176, TOP = 52, BASE = 154;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function svgEl(tag: string, attrs: Record<string, string | number>, text = ''): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text) e.textContent = text;
  return e;
}

const SHAPE_LABEL: Record<Shape, string> = { loop: 'Loop', 'out-and-back': 'Out and back' };
const ACTIVITY_LABEL: Record<Activity, string> = { hike: 'Hike', ski: 'Ski tour' };
const at = (start: Date, hours: number) => new Date(start.getTime() + hours * 3_600_000);
const km = (m: number) => formatDistance(m / 1000);

/**
 * Draws the card for a view, replacing what was there: the name, numbers and
 * graph in `box` (the sheet's lower part), the key points, start time and pace
 * in `more` (shown when the sheet is pulled up, as concept E scrolled to them).
 */
export function drawCard(box: HTMLElement, more: HTMLElement, view: CardView, calls: CardCalls): void {
  box.replaceChildren();
  more.replaceChildren();
  box.dataset.view = view.kind;
  if (view.kind !== 'route') {
    const head = el('div', 'route-head');
    const titles = el('div', 'route-titles');
    titles.append(el('div', 'route-meta', 'Routes'), el('div', 'route-name', view.kind === 'busy' ? view.name : 'Pick a trail'));
    head.append(titles);
    const text = view.kind === 'busy' ? 'Joining up the trail and reading its heights…'
      : view.kind === 'failed' ? view.text
      : view.zoomIn ? 'Zoom in until the trails show, then tap one to see its distance, climb, time and arrival times.'
      : 'Tap a trail on the map to see its distance, climb, time and arrival times.';
    box.append(head, el('p', 'route-hint', text));
    return;
  }
  const { route: r, start, pace } = view;
  const last = r.samples.length - 1;

  // Name and close.
  const head = el('div', 'route-head');
  const titles = el('div', 'route-titles');
  titles.append(el('div', 'route-meta', `${ACTIVITY_LABEL[r.activity]} · ${SHAPE_LABEL[r.shape]}`), el('div', 'route-name', r.name));
  const close = el('button', 'route-close');
  close.setAttribute('aria-label', 'Close the route');
  close.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  close.addEventListener('click', () => calls.close());
  head.append(titles, close);

  // Distance, climb, descent, time.
  const stats = el('div', 'route-stats');
  const stat = (label: string, value: string) => {
    const s = el('span', 'route-stat');
    s.append(el('span', 'route-stat-label', label), el('span', 'route-stat-value', value));
    return s;
  };
  stats.append(stat('Distance', km(r.totals.m)), stat('Up', formatElevation(r.totals.up)), stat('Down', formatElevation(r.totals.down)), stat('Time', formatDuration(r.hours[last]!)));

  // The elevation graph, with arrival times at the key points.
  const graph = el('div', 'route-graph');
  const width = Math.max(200, box.clientWidth || 358);
  const svg = svgEl('svg', { width, height: H, viewBox: `0 0 ${width} ${H}`, role: 'img', 'aria-label': 'Elevation graph of the whole trip with arrival times. Drag along it to see any spot.' });
  const total = r.totals.m || 1;
  const lo = Math.floor((r.totals.lo - 60) / 100) * 100, hi = Math.ceil((r.totals.hi + 60) / 100) * 100;
  const sx = (d: number) => (d / total) * width;
  const sy = (e: number) => TOP + (1 - (e - lo) / Math.max(1, hi - lo)) * (BASE - TOP);
  const step = Math.max(1, Math.floor(r.samples.length / 240));
  let path = '';
  for (let i = 0; i <= last; i += step) path += `${path ? 'L' : 'M'}${sx(r.samples[i]!.d).toFixed(1)},${sy(r.samples[i]!.e).toFixed(1)}`;
  path += `L${sx(r.samples[last]!.d).toFixed(1)},${sy(r.samples[last]!.e).toFixed(1)}`;
  svg.append(
    svgEl('path', { class: 'route-graph-area', d: `${path}L${width},${BASE}L0,${BASE}Z` }),
    svgEl('line', { class: 'route-graph-base', x1: 0, x2: width, y1: BASE, y2: BASE }),
    svgEl('path', { class: 'route-graph-line', d: path }),
    svgEl('text', { class: 'route-graph-label', x: width, y: sy(r.totals.hi) + 16, 'text-anchor': 'end' }, formatElevation(r.totals.hi)),
    svgEl('text', { class: 'route-graph-label', x: width - 54, y: BASE - 6, 'text-anchor': 'end' }, formatElevation(r.totals.lo)),
  );
  // Flags: number and arrival time over each key point, kept inside the graph and
  // apart from each other (close points get their flags side by side, each with a leader).
  const FLAG_W = 46, GAP = 2;
  const flags = r.keys.map((k) => {
    const s = r.samples[k.i]!;
    const px = sx(s.d), py = sy(s.e);
    return { k, px, py, bx: px - FLAG_W / 2, by: Math.max(0, py - 40) };
  });
  for (let j = 0; j < flags.length; j++) flags[j]!.bx = Math.max(j ? flags[j - 1]!.bx + FLAG_W + GAP : 0, flags[j]!.bx);
  for (let j = flags.length - 1; j >= 0; j--) flags[j]!.bx = Math.min(j < flags.length - 1 ? flags[j + 1]!.bx - FLAG_W - GAP : width - FLAG_W, flags[j]!.bx);
  for (const f of flags) {
    const g = svgEl('g', { class: 'route-flag' });
    g.append(
      svgEl('line', { class: 'route-flag-stem', x1: f.px, x2: f.px, y1: f.py, y2: BASE }),
      svgEl('line', { class: 'route-flag-leader', x1: f.bx + FLAG_W / 2, x2: f.px, y1: f.by + 30, y2: f.py }),
      svgEl('rect', { class: 'route-flag-box', x: f.bx, y: f.by, width: FLAG_W, height: 30, rx: 8 }),
      svgEl('text', { class: 'route-flag-n', x: f.bx + FLAG_W / 2, y: f.by + 12, 'text-anchor': 'middle' }, String(f.k.n)),
      svgEl('text', { class: 'route-flag-eta', x: f.bx + FLAG_W / 2, y: f.by + 25, 'text-anchor': 'middle' }, formatClock(at(start, r.hours[f.k.i]!), true)),
      svgEl('circle', { class: 'route-flag-dot', cx: f.px, cy: f.py, r: 3.5 }),
    );
    svg.append(g);
  }
  if (view.at !== null) {
    const s = r.samples[view.at]!;
    svg.append(
      svgEl('line', { class: 'route-graph-needle', x1: sx(s.d), x2: sx(s.d), y1: 30, y2: BASE }),
      svgEl('circle', { class: 'route-graph-dot', cx: sx(s.d), cy: sy(s.e), r: 5 }),
    );
  }
  svg.append(
    svgEl('text', { class: 'route-graph-label', x: 0, y: H - 4 }, km(0)),
    svgEl('text', { class: 'route-graph-label', x: width / 2, y: H - 4, 'text-anchor': 'middle' }, km(total / 2)),
    svgEl('text', { class: 'route-graph-label', x: width, y: H - 4, 'text-anchor': 'end' }, km(total)),
  );
  graph.append(svg);
  // Dragging along the graph: the spot's distance, height, slope and arrival time, and a dot on the map.
  const indexAt = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const d = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))) * total;
    let i = 0;
    while (i < last && r.samples[i]!.d < d) i++;
    return i;
  };
  let down = false;
  graph.addEventListener('pointerdown', (e) => { e.stopPropagation(); down = true; graph.setPointerCapture(e.pointerId); calls.scrub(indexAt(e.clientX)); });
  graph.addEventListener('pointermove', (e) => { if (down) { e.stopPropagation(); calls.scrub(indexAt(e.clientX)); } });
  graph.addEventListener('pointerup', () => { down = false; });
  graph.addEventListener('pointercancel', () => { down = false; });

  const readout = el('div', 'route-readout');
  if (view.at === null) readout.textContent = 'Drag along the graph to see any spot';
  else {
    const s = r.samples[view.at]!;
    readout.textContent = `${km(s.d)} · ${formatElevation(s.e)} · ${Math.round(s.s)}° slope · there at ${formatClock(at(start, r.hours[view.at]!))}`;
  }

  // A card per key point: number, distance and height, name, arrival time.
  const kps = el('div', 'route-keys');
  for (const k of r.keys) {
    const s = r.samples[k.i]!;
    const c = el('div', 'route-key');
    const top = el('div', 'route-key-top');
    top.append(el('span', 'route-key-n', String(k.n)), el('span', 'route-key-where', `${km(s.d)} · ${formatElevation(s.e)}`));
    c.append(top, el('div', 'route-key-name', k.name), el('div', 'route-key-eta', formatClock(at(start, r.hours[k.i]!))));
    kps.append(c);
  }

  // Start time and pace.
  const controls = el('div', 'route-controls');
  const stepBtn = (label: string, text: string, on: boolean, fn: () => void) => {
    const b = el('button', 'route-step', text);
    b.setAttribute('aria-label', label);
    b.disabled = !on;
    b.addEventListener('click', fn);
    return b;
  };
  const startBox = el('div', 'route-start');
  startBox.append(el('span', 'route-start-label', 'Start'), el('span', 'route-start-time', formatClock(start)));
  const paces = el('div', 'route-paces');
  paces.setAttribute('role', 'radiogroup');
  paces.setAttribute('aria-label', 'Pace');
  for (const p of ['relaxed', 'moderate', 'fast'] as Pace[]) {
    const b = el('button', 'route-pace', PACE_LABEL[p]);
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(p === pace));
    b.addEventListener('click', () => calls.pace(p));
    paces.append(b);
  }
  controls.append(stepBtn('Start earlier', '−', view.canEarlier, () => calls.earlier()), startBox, stepBtn('Start later', '+', view.canLater, () => calls.later()), paces);

  const note = el('p', 'route-note', `Times use ${METHOD[r.activity]}, at your pace. The start time is the app's time.`);
  box.append(head, stats, graph, readout);
  more.append(el('div', 'route-more-title', 'Arrival times'), kps, controls, note);
}
