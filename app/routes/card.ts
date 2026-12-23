// The route card (Routes layer, Kaden's concepts D and E, Dec 12 2026): in the
// sheet's lower part, in place of the time bar. It opens on the list (D): a
// search of every trail, filters for length, climb and activity, and the trails
// in the map's area, each with its shape. A picked route (E) shows the name,
// distance, climb, descent and time, the elevation graph of the whole trip with
// arrival times at the key points, a card per key point, the start time and the
// pace. Drawing a route (the pencil beside the search) has its own panel, which
// also edits a picked route (the pencil on its card, Kaden, Dec 22 2026).
import { formatClock, formatDistance, formatDuration, formatElevation } from '../../core/units/format';
import { grades, PACE_LABEL, POINT_KINDS, POINT_LABEL, type PointKind, type Activity, type KeyPoint, type Pace, type Sample, type Shape, type Totals } from '../../core/routes/route';
import type { LngLat } from '../../core/routes/join';
import { ACTIVITIES, clampRange, GAIN_SLIDER, isAny, LENGTH_SLIDER, type ActivityFilter, type Range, type Slider } from '../../core/routes/list';
import { SLOPE_FROM, SLOPE_STOPS, slopeColour, themeNow } from './slope';
import type { PointWeather } from '../../core/routes/weather';
import { formatCm, formatDegrees, formatMm, formatSpeed } from '../../core/units/format';
import { rampColor, tokenRamp } from '../../core/color/ramp';
import { precipColour } from '../../core/precip/colours';
import tokens from '../../design/tokens.json';
import { MAX_NAME, MAX_NOTE } from '../../core/routes/saved';
import './routes.css';

export interface CardRoute {
  name: string;
  activity: Activity;
  shape: Shape;
  /** A listed or tapped trail changed with the pencil. */
  edited: boolean;
  samples: Sample[];
  totals: Totals;
  keys: KeyPoint[];
  /** Hours from the start to each sample, at the pace chosen. */
  hours: number[];
  /** A hike's trails, in order ("Via Garibaldi Lake Trail, Taylor Meadows Trail, Black Tusk Trail"); empty for one trail. */
  via: string;
  /** Each key point's weather at its height and arrival time; null until the pin's forecast is in. */
  weather?: (PointWeather | null)[] | null;
}

/** One trail in the list. */
export interface ListItem {
  /** A listed trail's number, or a saved hike's id. */
  id: number | string;
  name: string;
  /** "Hike · Out and back · 1.2 km away". */
  meta: string;
  /** "6 km · 450 m up · 2 h 30 min", or the distance alone until the heights are read. */
  line: string;
  /** A hike's trails: "Via Garibaldi Lake Trail, Taylor Meadows Trail and 2 more"; empty for a single trail. */
  via: string;
  shape: LngLat[];
  /** Heights along the trip, for the faint profile behind the shape, once read. */
  profile: number[] | null;
}

export type FilterId = 'activity' | 'length' | 'gain';

/** The card's three lists (Kaden, Dec 22 2026): every trail, the hikes saved for later, and the ones done. */
export type ListTab = 'find' | 'saved' | 'done';

/** The foot of the saved and completed lists: the backup and what was just taken away. */
export interface MyListView {
  /** "Not backed up yet…", or when it last was. */
  backup: string;
  /** There is something to back up. */
  any: boolean;
  /** The form open: making a backup, or the password of one being restored. */
  form: 'none' | 'backup' | 'unlock';
  busy: boolean;
  /** What just happened, with an Undo after a hike was removed. */
  message: string;
  canUndo: boolean;
}

/** The route on the card among my hikes. */
export interface MineView {
  state: 'none' | 'saved' | 'done';
  /** Changed since it was saved. */
  changed: boolean;
  name: string;
  /** The day it was done, "2026-12-22". */
  done: string;
  today: string;
  note: string;
  /** Why it could not be kept. */
  problem: string;
}

export interface BrowseView {
  kind: 'browse';
  tab: ListTab;
  counts: { saved: number; done: number };
  /** Set on the saved and completed lists. */
  mine: MyListView | null;
  query: string;
  activity: ActivityFilter;
  /** Trip length and climb, metres, from the two-sided sliders (Kaden, Dec 13). */
  length: Range;
  gain: Range;
  menu: FilterId | null;
  items: ListItem[];
  /** Words for the count row: "12 routes in view". */
  count: string;
  /** No trails file for this place, or the map too far out: why the list is empty. */
  empty: string;
}

export interface DrawView {
  kind: 'draw';
  follow: boolean;
  points: number;
  canUndo: boolean;
  /** The hint before two points; empty once there are stats. */
  line: string;
  /** Distance, climb, descent and time of the route so far (Kaden, Dec 12: shown live while drawing); null before two points. Values are text, "…" while heights are read. */
  stats: { distance: string; up: string; down: string; time: string } | null;
  note: string;
  /** A made route being changed: its name and shape, and which of its points is picked (from 1). Null while drawing a new one. */
  edit: { name: string; shape: Shape; picked: number | null; of: number } | null;
}

export type CardView =
  | BrowseView
  | DrawView
  | { kind: 'busy'; name: string }
  | { kind: 'failed'; text: string }
  | { kind: 'route'; route: CardRoute; start: Date; pace: Pace; at: number | null; canEarlier: boolean; canLater: boolean; points: ReadonlySet<PointKind>; shapes: Shape[]; shapeNote: string; mine: MineView };

export interface CardCalls {
  close(): void;
  earlier(): void;
  later(): void;
  pace(p: Pace): void;
  /** The finger on the graph: a sample's index, or null when it lifts. */
  /** A spot on the graph touched: the card shows it itself; this moves the dot on the map. */
  scrub(i: number | null): void;
  query(text: string): void;
  menu(id: FilterId | null): void;
  filter(id: FilterId, value: string): void;
  /** A slider let go: its range. */
  range(id: 'length' | 'gain', value: Range): void;
  reset(): void;
  pick(id: number | string): void;
  tab(to: ListTab): void;
  /** The route kept for later, or its changes kept. */
  save(): void;
  markDone(): void;
  /** Taken out of the saved or completed list. */
  removeHike(): void;
  /** A completed hike put on the saved list too. */
  again(): void;
  /** A field of a kept hike changed. */
  field(id: 'name' | 'note' | 'done', value: string): void;
  undoRemove(): void;
  backupForm(form: MyListView['form']): void;
  backup(password: string): void;
  restore(file: File): void;
  unlock(password: string): void;
  /** The pencil: start drawing a route. */
  draw(): void;
  drawFollow(on: boolean): void;
  /** The route made out and back, one way or a loop (Kaden, Dec 13). */
  shape(to: Shape): void;
  /** The same trip walked the other way (Kaden, Dec 15 2026). */
  reverse(): void;
  /** A kind of point switched on or off on the route card. */
  point(kind: PointKind): void;
  /** The route card's pencil: change this route. */
  edit(): void;
  drawUndo(): void;
  /** The picked point taken away. */
  drawRemove(): void;
  drawDone(): void;
  drawCancel(): void;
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

export const SHAPE_LABEL: Record<Shape, string> = { loop: 'Loop', 'out-and-back': 'Out and back', 'one-way': 'One way' };
const ACTIVITY_LABEL: Record<Activity, string> = { hike: 'Hike', ski: 'Ski tour' };
const at = (start: Date, hours: number) => new Date(start.getTime() + hours * 3_600_000);
const km = (m: number) => formatDistance(m / 1000);

/**
 * Draws the card for a view, replacing what was there: the name, numbers and
 * graph in `box` (the sheet's lower part), the key points, start time and pace
 * in `more` (shown when the sheet is pulled up, as concept E scrolled to them).
 */
export function drawCard(box: HTMLElement, more: HTMLElement, view: CardView, calls: CardCalls): void {
  if (view.kind === 'browse') { drawBrowse(box, more, view, calls); return; }
  box.replaceChildren();
  more.replaceChildren();
  box.dataset.view = view.kind;
  if (view.kind === 'draw') { drawDrawing(box, view, calls); return; }
  if (view.kind !== 'route') {
    const head = el('div', 'route-head');
    const titles = el('div', 'route-titles');
    titles.append(el('div', 'route-meta', 'Routes'), el('div', 'route-name', view.kind === 'busy' ? view.name : 'Pick a trail'));
    head.append(titles);
    const text = view.kind === 'busy' ? 'Joining up the trail and reading its heights…'
      : view.kind === 'failed' ? view.text
      : '';
    box.append(head, el('p', 'route-hint', text));
    return;
  }
  const { route: r, start, pace } = view;
  const last = r.samples.length - 1;

  // Name and close.
  const head = el('div', 'route-head');
  const titles = el('div', 'route-titles');
  titles.append(el('div', 'route-meta', `${ACTIVITY_LABEL[r.activity]} · ${SHAPE_LABEL[r.shape]}${r.edited ? ' · Edited' : ''}${view.mine.state === 'done' ? ' · Completed' : ''}`), el('div', 'route-name', r.name));
  if (r.via) titles.append(el('div', 'route-via', r.via));
  const close = el('button', 'route-close');
  close.setAttribute('aria-label', 'Close the route');
  close.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  close.addEventListener('click', () => calls.close());
  const edit = button('route-close', '', () => calls.edit(), 'Edit the route');
  edit.innerHTML = PENCIL;
  head.append(titles);
  const mine = view.mine;
  if (mine.state !== 'done') {
    const kept = mine.state === 'saved' && !mine.changed;
    const mark = button('route-close route-mark', '', () => (kept ? calls.removeHike() : calls.save()), mine.state === 'none' ? 'Save the route' : mine.changed ? 'Save the changes' : 'Saved. Remove it from saved hikes');
    mark.setAttribute('aria-pressed', String(kept));
    mark.innerHTML = BOOKMARK;
    head.append(mark);
  }
  head.append(edit, close);

  // Distance, climb, descent, time.
  const stats = statRow([['Distance', km(r.totals.m)], ['Up', formatElevation(r.totals.up)], ['Down', formatElevation(r.totals.down)], ['Time', formatDuration(r.hours[last]!)]]);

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
  svg.append(svgEl('path', { class: 'route-graph-area', d: `${path}L${width},${BASE}L0,${BASE}Z` }));
  // The slope under the line (Kaden, Dec 13): one gradient along the trip, clear where it is gentle,
  // so the colour runs smoothly without seams between shapes.
  // Over about 250 m: switchbacks and the terrain's pixels would otherwise stripe it.
  const grade = grades(r.samples, 250);
  const theme = themeNow();
  const gradId = `route-slope-${++gradientSeq}`;
  const grad = svgEl('linearGradient', { id: gradId, x1: 0, x2: 1, y1: 0, y2: 0 });
  for (let i = 0; i <= last; i += step) {
    // Fading in from half the first coloured grade, so ground near it does not flicker on and off.
    const g = grade[i]!;
    const fade = Math.max(0, Math.min(1, (g - SLOPE_FROM / 2) / (SLOPE_FROM / 2)));
    grad.append(svgEl('stop', { offset: (r.samples[i]!.d / total).toFixed(4), 'stop-color': slopeColour(Math.max(g, SLOPE_FROM), theme)!, 'stop-opacity': fade.toFixed(2) }));
  }
  const defs = svgEl('defs', {});
  defs.append(grad);
  svg.append(defs, svgEl('path', { class: 'route-graph-slope', d: `${path}L${width},${BASE}L0,${BASE}Z`, fill: `url(#${gradId})` }));
  svg.append(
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
  // The needle and its dot: always there, hidden until the graph is touched, moved in place while dragging.
  const needle = svgEl('line', { class: 'route-graph-needle', x1: 0, x2: 0, y1: 30, y2: BASE });
  const dot = svgEl('circle', { class: 'route-graph-dot', cx: 0, cy: 0, r: 5 });
  svg.append(needle, dot);
  svg.append(
    svgEl('text', { class: 'route-graph-label', x: 0, y: H - 4 }, km(0)),
    svgEl('text', { class: 'route-graph-label', x: width / 2, y: H - 4, 'text-anchor': 'middle' }, km(total / 2)),
    svgEl('text', { class: 'route-graph-label', x: width, y: H - 4, 'text-anchor': 'end' }, km(total)),
  );
  graph.append(svg);
  const readout = el('div', 'route-readout');
  // One spot shown: the needle, the dot and the words. Done here rather than by drawing the card
  // again, which would take the graph from under a dragging finger (Kaden, Dec 12: drag, not only tap).
  const showAt = (i: number | null) => {
    needle.style.display = dot.style.display = i === null ? 'none' : '';
    if (i === null) { readout.textContent = ''; return; }
    const s = r.samples[i]!;
    needle.setAttribute('x1', String(sx(s.d)));
    needle.setAttribute('x2', String(sx(s.d)));
    dot.setAttribute('cx', String(sx(s.d)));
    dot.setAttribute('cy', String(sy(s.e)));
    readout.textContent = `${km(s.d)} · ${formatElevation(s.e)} · ${Math.round(s.s)}° slope · there at ${formatClock(at(start, r.hours[i]!))}`;
  };
  showAt(view.at);
  // Dragging along the graph: the spot's distance, height, slope and arrival time, and a dot on the map.
  const indexAt = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const d = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))) * total;
    let i = 0;
    while (i < last && r.samples[i]!.d < d) i++;
    return i;
  };
  const scrub = (clientX: number) => { const i = indexAt(clientX); showAt(i); calls.scrub(i); };
  let down = false;
  graph.addEventListener('pointerdown', (e) => { e.stopPropagation(); down = true; graph.setPointerCapture(e.pointerId); scrub(e.clientX); });
  graph.addEventListener('pointermove', (e) => { if (down) { e.stopPropagation(); scrub(e.clientX); } });
  graph.addEventListener('pointerup', () => { down = false; });
  graph.addEventListener('pointercancel', () => { down = false; });

  // The key points as a list (Round 8–9 boards, Kaden, Dec 15 2026): name, height and arrival time, then
  // coloured tiles with the weather there and then: Temp, Snow, Wind, and Watch only when it matters.
  const kps = el('div', 'route-keys');
  const headRow = el('div', 'route-key route-key-head');
  headRow.append(el('span'), ...['Temp', 'Snow', 'Wind', 'Watch'].map((x) => el('span', 'route-key-col', x)));
  kps.append(headRow);
  r.keys.forEach((k, j) => {
    const s = r.samples[k.i]!;
    const row = el('div', 'route-key');
    const what = el('div', 'route-key-what');
    what.append(el('span', 'route-key-name', k.name), el('span', 'route-key-where', `${formatElevation(s.e)} · ${formatClock(at(start, r.hours[k.i]!))}`));
    row.append(what);
    const w = r.weather?.[j] ?? null;
    row.append(...weatherTiles(w));
    kps.append(row);
  });
  if (!r.weather) kps.append(el('div', 'route-key-wait', 'The weather at each point comes with the pin’s forecast.'));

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

  // What the colours mean: a strip from the first coloured grade to the steepest.
  const legend = el('div', 'route-slope-legend');
  legend.append(el('span', 'route-slope-title', 'Slope'));
  for (const g of SLOPE_STOPS) {
    const key = el('span', 'route-slope-key');
    const sw = el('span', 'route-slope-swatch');
    sw.style.background = slopeColour(g, theme)!;
    key.append(sw, `${g}%${g === SLOPE_STOPS[SLOPE_STOPS.length - 1] ? '+' : ''}`);
    legend.append(key);
  }
  box.append(head, stats, graph, legend, readout);
  // Which points are marked (Kaden, Dec 12): each kind switched on or off here.
  const toggles = el('div', 'route-chips route-points');
  toggles.setAttribute('role', 'group');
  toggles.setAttribute('aria-label', 'Points on the route');
  for (const k of POINT_KINDS) {
    const b = button('route-chip', POINT_LABEL[k], () => calls.point(k));
    b.setAttribute('aria-pressed', String(view.points.has(k)));
    toggles.append(b);
  }
  // The trip's shape: out and back, one way, or round a loop (Kaden, Dec 13), and the other way round (Dec 15).
  const trip = el('div', 'route-trip');
  if (view.shapes.length) {
    const shapes = el('div', 'route-paces route-shapes');
    shapes.setAttribute('role', 'radiogroup');
    shapes.setAttribute('aria-label', 'Trip');
    for (const sh of view.shapes) {
      const b = button('route-pace', SHAPE_LABEL[sh], () => calls.shape(sh));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(r.shape === sh));
      shapes.append(b);
    }
    trip.append(shapes);
  }
  const rb = button('route-chip route-reverse', 'Reverse direction', () => calls.reverse());
  rb.innerHTML = `${REVERSE}<span>Reverse direction</span>`;
  trip.append(rb);
  drawMine(more, mine, calls, (name) => { titles.querySelector('.route-name')!.textContent = name; });
  more.append(el('div', 'route-more-title', 'Trip'), trip);
  if (view.shapeNote) more.append(el('p', 'route-note', view.shapeNote));
  more.append(el('div', 'route-more-title', 'Arrival times'), kps, controls, el('div', 'route-more-title', 'Points on the route'), toggles);
}

/** Each graph's slope gradient gets its own id. */
let gradientSeq = 0;

/** The row of numbers at the top of a route: distance, climb, descent, time. */
function statRow(items: [string, string][]): HTMLElement {
  const row = el('div', 'route-stats');
  for (const [label, value] of items) {
    const s = el('span', 'route-stat');
    s.append(el('span', 'route-stat-label', label), el('span', 'route-stat-value', value));
    row.append(s);
  }
  return row;
}

const button = (cls: string, text: string, fn: () => void, label?: string) => {
  const b = el('button', cls, text);
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', fn);
  return b;
};
const PENCIL = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/></svg>';
const BOOKMARK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 4h11v16.5L12 16l-5.5 4.5z"/></svg>';
const REVERSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v15M3.5 7.5 7 4l3.5 3.5M17 20V5M13.5 16.5 17 20l3.5-3.5"/></svg>';
const CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

/** A labelled field. Its class tells the card a finger is typing, so it is not drawn again meanwhile. */
function field(label: string, type: string, value: string, onChange?: (v: string) => void): { row: HTMLElement; input: HTMLInputElement } {
  const row = el('label', 'route-field');
  const input = el('input', 'route-field-input');
  input.type = type;
  input.value = value;
  if (onChange) input.addEventListener('change', () => onChange(input.value));
  row.append(el('span', 'route-field-label', label), input);
  return { row, input };
}

/** The route among my hikes: save it, mark it as done, and once kept its name, day and note. */
function drawMine(more: HTMLElement, m: MineView, calls: CardCalls, named: (name: string) => void): void {
  more.append(el('div', 'route-more-title', m.state === 'done' ? 'Completed hike' : m.state === 'saved' ? 'Saved hike' : 'My hikes'));
  if (m.state !== 'none') {
    const name = field('Name', 'text', m.name, (v) => { if (v.trim()) { named(v.trim()); calls.field('name', v); } else name.input.value = m.name; });
    name.input.maxLength = MAX_NAME;
    more.append(name.row);
    if (m.state === 'done') {
      const day = field('Done on', 'date', m.done, (v) => { if (v) calls.field('done', v); });
      day.input.max = m.today;
      more.append(day.row);
    }
    const note = field('Note', 'text', m.note, (v) => calls.field('note', v));
    note.input.maxLength = MAX_NOTE;
    more.append(note.row);
  }
  const acts = el('div', 'route-actions');
  if (m.state === 'none') acts.append(button('route-action', 'Save', () => calls.save()));
  else {
    acts.append(button('route-action', 'Remove', () => calls.removeHike()));
    if (m.changed) acts.append(button('route-action', 'Save changes', () => calls.save()));
  }
  if (m.state === 'done') acts.append(button('route-action', 'Do it again', () => calls.again()));
  else acts.append(button('route-action route-action-main', 'Mark as done', () => calls.markDone()));
  more.append(acts);
  if (m.problem) more.append(el('p', 'route-note route-problem', m.problem));
}

/** Back up and restore, at the foot of the saved and completed lists. */
function drawBackup(box: HTMLElement, m: MyListView, calls: CardCalls): void {
  const form = (label: string, act: string, go: (password: string) => void, twice = false) => {
    const f = el('form', 'route-backup');
    const pw = field(label, 'password', '');
    pw.input.autocomplete = 'off';
    const acts = el('div', 'route-actions');
    const cancel = button('route-action', 'Cancel', () => calls.backupForm('none'));
    cancel.type = 'button';
    const ok = el('button', 'route-action route-action-main', act);
    ok.disabled = cancel.disabled = m.busy;
    acts.append(cancel, ok);
    f.append(pw.row);
    // A new password is typed twice: a slip in it would make a backup that never opens.
    const again = twice ? field('Password again', 'password', '') : null;
    const said = el('p', 'route-note');
    said.setAttribute('role', 'alert');
    if (again) { again.input.autocomplete = 'off'; f.append(again.row, said); }
    f.append(acts);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (again && again.input.value !== pw.input.value) said.textContent = 'The two passwords are not the same.';
      else go(pw.input.value);
    });
    return f;
  };
  box.append(el('div', 'route-more-title', 'Backup'), el('p', 'route-note', m.backup));
  if (m.form === 'backup') {
    box.append(el('p', 'route-note', 'If you set a password, the file only opens with it, and there is no way to reset it.'), form('Password (optional)', 'Make backup', (p) => calls.backup(p), true));
    return;
  }
  if (m.form === 'unlock') { box.append(form('Password of this backup', 'Restore', (p) => calls.unlock(p))); return; }
  const acts = el('div', 'route-actions');
  const pick = el('input', 'route-file');
  pick.type = 'file';
  pick.accept = '.json,application/json';
  pick.setAttribute('aria-label', 'Backup file');
  pick.hidden = true;
  pick.addEventListener('change', () => { const f = pick.files?.[0]; if (f) calls.restore(f); });
  const restore = button('route-action', 'Restore', () => pick.click());
  const make = button('route-action', 'Back up', () => calls.backupForm('backup'));
  restore.disabled = make.disabled = m.busy;
  acts.append(restore, ...(m.any ? [make] : []), pick);
  box.append(acts);
}

const TABS: [ListTab, string][] = [['find', 'Find'], ['saved', 'Saved'], ['done', 'Completed']];

/** The route's shape in a small box, north up, with its profile faint behind it. */
function thumb(shape: LngLat[], profile: number[] | null): SVGElement {
  const W = 72, Hh = 64, pad = 8;
  const svg = svgEl('svg', { class: 'route-thumb', width: W, height: Hh, viewBox: `0 0 ${W} ${Hh}`, 'aria-hidden': 'true' });
  if (profile && profile.length > 1) {
    const lo = Math.min(...profile), hi = Math.max(...profile);
    let d = `M0,${Hh}`;
    profile.forEach((e, i) => { d += `L${((i / (profile.length - 1)) * W).toFixed(1)},${(Hh - 4 - ((e - lo) / Math.max(1, hi - lo)) * (Hh * 0.45)).toFixed(1)}`; });
    svg.append(svgEl('path', { class: 'route-thumb-profile', d: `${d}L${W},${Hh}Z` }));
  }
  if (shape.length > 1) {
    const kx = Math.cos((shape[0]![1] * Math.PI) / 180);
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    for (const [x, y] of shape) { w = Math.min(w, x * kx); e = Math.max(e, x * kx); s = Math.min(s, y); n = Math.max(n, y); }
    const k = Math.min((W - 2 * pad) / Math.max(1e-9, e - w), (Hh - 2 * pad) / Math.max(1e-9, n - s));
    const ox = (W - (e - w) * k) / 2, oy = (Hh - (n - s) * k) / 2;
    const d = shape.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + (x * kx - w) * k).toFixed(1)},${(oy + (n - y) * k).toFixed(1)}`).join('');
    svg.append(svgEl('path', { class: 'route-thumb-line', d }));
  }
  return svg;
}

/** A range in words: "Any length", "Up to 12 km", "4 km or more", "4 to 12 km". */
function rangeText(r: Range, any: string, fmt: (m: number) => string): string {
  if (isAny(r)) return any;
  if (r[1] === Infinity) return `${fmt(r[0])} or more`;
  if (r[0] <= 0) return `Up to ${fmt(r[1])}`;
  return `${fmt(r[0])} to ${fmt(r[1])}`;
}

const SLIDERS: { id: 'length' | 'gain'; title: string; any: string; slider: Slider; fmt: (m: number) => string }[] = [
  { id: 'length', title: 'Length', any: 'Any length', slider: LENGTH_SLIDER, fmt: (m) => km(m) },
  { id: 'gain', title: 'Climb', any: 'Any climb', slider: GAIN_SLIDER, fmt: (m) => formatElevation(m) },
];

/**
 * A two-sided slider (Kaden, Dec 13): two range inputs on one track, each end
 * kept from passing the other. While a thumb moves, only its words and the
 * track change here; the list is asked again when it is let go, so the card
 * is not drawn again under the finger.
 */
function rangeSlider(s: (typeof SLIDERS)[number], value: Range, onDone: (r: Range) => void): HTMLElement {
  const box = el('div', 'route-range');
  const words = el('div', 'route-range-text', rangeText(value, s.any, s.fmt));
  const track = el('div', 'route-range-track');
  const fill = el('div', 'route-range-fill');
  track.append(fill);
  const input = (v: number, label: string) => {
    const i = el('input', 'route-range-input');
    i.type = 'range';
    i.min = '0';
    i.max = String(s.slider.max);
    i.step = String(s.slider.step);
    i.value = String(Math.min(v, s.slider.max));
    i.setAttribute('aria-label', label);
    return i;
  };
  const lo = input(value[0], `${s.title}, from`), hi = input(value[1], `${s.title}, to`);
  const now = (): Range => clampRange(Number(lo.value), Number(hi.value), s.slider);
  const show = () => {
    // Each end stops at the other.
    if (Number(lo.value) > Number(hi.value)) { if (document.activeElement === hi) hi.value = lo.value; else lo.value = hi.value; }
    const r = now();
    words.textContent = rangeText(r, s.any, s.fmt);
    const a = (Number(lo.value) / s.slider.max) * 100, b = (Number(hi.value) / s.slider.max) * 100;
    fill.style.left = `${a}%`;
    fill.style.width = `${b - a}%`;
    lo.setAttribute('aria-valuetext', r[0] ? s.fmt(r[0]) : '0');
    hi.setAttribute('aria-valuetext', r[1] === Infinity ? 'no limit' : s.fmt(r[1]));
  };
  for (const i of [lo, hi]) {
    i.addEventListener('input', show);
    i.addEventListener('change', () => onDone(now()));
  }
  show();
  const ends = el('div', 'route-range-ends');
  ends.append(el('span', '', s.fmt(0)), el('span', '', `${s.fmt(s.slider.max)}+`));
  track.append(lo, hi);
  box.append(words, track, ends);
  return box;
}

/**
 * The list (concept D). The search field stays in place between draws, so
 * typing is never interrupted; only what is under it is drawn again.
 */
function drawBrowse(box: HTMLElement, more: HTMLElement, v: BrowseView, calls: CardCalls): void {
  if (box.dataset.view !== 'browse' || !box.querySelector('.route-search')) {
    box.replaceChildren();
    box.dataset.view = 'browse';
    const search = el('label', 'route-search');
    search.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
    const input = el('input', 'route-search-input');
    input.type = 'search';
    input.placeholder = 'Search all hikes';
    input.setAttribute('aria-label', 'Search all hikes');
    input.enterKeyHint = 'search';
    input.addEventListener('input', () => calls.query(input.value));
    search.append(input);
    // The pencil: draw your own route (concept D put it on the map; beside the search it never meets the map's buttons).
    const pencil = el('button', 'route-pencil');
    pencil.setAttribute('aria-label', 'Draw a route');
    pencil.innerHTML = PENCIL;
    const row = el('div', 'route-search-row');
    row.append(search, pencil);
    box.append(el('div', 'route-paces route-tabs'), row, el('div', 'route-browse'));
  }
  const input = box.querySelector<HTMLInputElement>('.route-search-input')!;
  if (input.value !== v.query) input.value = v.query;
  const looksIn = v.tab === 'find' ? 'Search all hikes' : v.tab === 'saved' ? 'Search saved hikes' : 'Search completed hikes';
  input.placeholder = looksIn;
  input.setAttribute('aria-label', looksIn);
  const tabs = box.querySelector<HTMLElement>('.route-tabs')!;
  tabs.setAttribute('role', 'radiogroup');
  tabs.setAttribute('aria-label', 'List');
  tabs.replaceChildren(...TABS.map(([id, label]) => {
    const n = id === 'find' ? 0 : v.counts[id];
    const b = button('route-pace', n ? `${label} ${n}` : label, () => calls.tab(id));
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(v.tab === id));
    return b;
  }));
  box.querySelector<HTMLButtonElement>('.route-pencil')!.onclick = () => calls.draw();
  const body = box.querySelector<HTMLElement>('.route-browse')!;
  // A slider used from the keyboard keeps its focus when the list is drawn again.
  const focused = document.activeElement?.classList.contains('route-range-input') ? document.activeElement.getAttribute('aria-label') : null;
  body.replaceChildren();
  more.replaceChildren();

  if (v.mine) { drawMyList(body, more, v, v.mine, calls); return; }

  // Filter chips: all filters off, then activity, length and climb, each opening its choices below.
  const chips = el('div', 'route-chips');
  const anyOn = v.activity !== 'any' || !isAny(v.length) || !isAny(v.gain);
  const all = button('route-chip', anyOn ? 'Clear' : 'All', () => calls.reset(), anyOn ? 'Clear the filters' : 'No filters on');
  all.setAttribute('aria-pressed', 'false');
  chips.append(all);
  const chip = (id: FilterId, title: string, on: boolean, label: string) => {
    const c = button('route-chip', '', () => calls.menu(v.menu === id ? null : id));
    c.append(label);
    c.insertAdjacentHTML('beforeend', CHEVRON);
    c.setAttribute('aria-pressed', String(on));
    c.setAttribute('aria-expanded', String(v.menu === id));
    c.setAttribute('aria-label', `${title}: ${on ? label : 'any'}`);
    chips.append(c);
  };
  const activity = ACTIVITIES.find((a) => a[0] === v.activity)!;
  chip('activity', 'Activity', v.activity !== 'any', v.activity !== 'any' ? activity[1] : 'Activity');
  for (const s of SLIDERS) chip(s.id, s.title, !isAny(v[s.id]), isAny(v[s.id]) ? s.title : rangeText(v[s.id], s.any, s.fmt));
  body.append(chips);
  if (v.menu === 'activity') {
    const menu = el('div', 'route-menu');
    menu.setAttribute('role', 'radiogroup');
    menu.setAttribute('aria-label', 'Activity');
    for (const [value, label] of ACTIVITIES) {
      const b = button('route-option', label, () => calls.filter('activity', value));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(v.activity === value));
      menu.append(b);
    }
    body.append(menu);
  }
  const open = SLIDERS.find((s) => s.id === v.menu);
  if (open) {
    const menu = el('div', 'route-menu');
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', open.title);
    menu.append(rangeSlider(open, v[open.id], (r) => calls.range(open.id, r)));
    body.append(menu);
    if (focused) menu.querySelector<HTMLInputElement>(`[aria-label="${focused}"]`)?.focus();
  }
  const count = el('div', 'route-count');
  count.append(el('span', 'route-count-text', v.count), el('span', 'route-count-sort', 'Closest first'));
  body.append(count);
  if (!v.items.length) { body.append(el('p', 'route-hint', v.empty)); return; }

  drawItems(body, more, v.items, calls);
}

/** The saved or completed hikes, then the backup: under the list, or in sight when there is no list yet. */
function drawMyList(body: HTMLElement, more: HTMLElement, v: BrowseView, m: MyListView, calls: CardCalls): void {
  if (m.message) {
    const said = el('div', 'route-said');
    said.setAttribute('role', 'status');
    said.append(el('span', '', m.message));
    if (m.canUndo) said.append(button('route-chip', 'Undo', () => calls.undoRemove()));
    body.append(said);
  }
  const count = el('div', 'route-count');
  count.append(el('span', 'route-count-text', v.count), el('span', 'route-count-sort', 'Latest first'));
  body.append(count);
  if (v.items.length) drawItems(body, more, v.items, calls);
  else body.append(el('p', 'route-hint', v.empty));
  // A form takes the place of the list's foot, in sight where the sheet is not pulled up.
  drawBackup(v.items.length && m.form === 'none' ? more : body, m, calls);
}

function drawItems(body: HTMLElement, more: HTMLElement, items: ListItem[], calls: CardCalls): void {
  const card = (it: ListItem) => {
    const b = el('button', 'route-item');
    b.dataset.id = String(it.id);
    b.addEventListener('click', () => calls.pick(it.id));
    const text = el('div', 'route-item-text');
    text.append(el('div', 'route-item-name', it.name), el('div', 'route-item-meta', it.meta), el('div', 'route-item-line', it.line));
    if (it.via) text.append(el('div', 'route-item-via', it.via));
    b.append(thumb(it.shape, it.profile), text);
    return b;
  };
  // Two in the lower part, the rest when the sheet is pulled up.
  const list = el('div', 'route-list');
  for (const it of items.slice(0, 2)) list.append(card(it));
  body.append(list);
  if (items.length > 2) {
    const rest = el('div', 'route-list');
    for (const it of items.slice(2)) rest.append(card(it));
    more.append(rest);
  }
}

/** Drawing a route: how to add points, follow trails or straight lines, and the route so far. */
function drawDrawing(box: HTMLElement, v: DrawView, calls: CardCalls): void {
  const head = el('div', 'route-head');
  const titles = el('div', 'route-titles');
  titles.append(el('div', 'route-meta', v.edit ? `Editing · ${SHAPE_LABEL[v.edit.shape]}` : 'Your route'), el('div', 'route-name', v.edit?.name ?? 'Draw a route'));
  head.append(titles, button('route-close', '', () => calls.drawCancel(), v.edit ? 'Stop editing' : 'Stop drawing'));
  head.querySelector('.route-close')!.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const how = el('div', 'route-paces');
  how.setAttribute('role', 'radiogroup');
  how.setAttribute('aria-label', 'Between points');
  for (const [on, label] of [[true, 'Follow trails'], [false, 'Straight lines']] as const) {
    const b = button('route-pace', label, () => calls.drawFollow(on));
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(v.follow === on));
    how.append(b);
  }
  const line = v.stats ? statRow([['Distance', v.stats.distance], ['Up', v.stats.up], ['Down', v.stats.down], ['Time', v.stats.time]]) : el('div', 'route-draw-line', v.line);
  const actions = el('div', 'route-actions');
  const undo = button('route-action', 'Undo', () => calls.drawUndo());
  undo.disabled = !v.canUndo;
  const done = button('route-action route-action-main', 'Done', () => calls.drawDone());
  done.disabled = v.points < 2;
  actions.append(undo);
  if (v.edit) {
    const remove = button('route-action', 'Remove', () => calls.drawRemove(), 'Remove the point');
    remove.disabled = v.edit.picked === null;
    actions.append(remove);
  }
  actions.append(done);
  box.append(head, how, line);
  if (v.edit) box.append(el('div', 'route-hint', v.edit.picked === null ? 'Drag a point, or tap the line to add one.' : `Point ${v.edit.picked} of ${v.edit.of}: tap where it should go.`));
  box.append(actions);
  if (v.note) box.append(el('p', 'route-note', v.note));
}

const TEMP_RAMP = tokenRamp(tokens.data.temperature);
const WIND_RAMP = tokenRamp(tokens.data.wind);
const css = (c: [number, number, number, number] | number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

/** The weather tiles of a key point: each a square in its layer's colour for the value, the reading on it. */
function weatherTiles(w: PointWeather | null): HTMLElement[] {
  const tile = (value: string, colour: string | null, cls = '') => {
    const t = el('span', `route-tile${cls}`, value);
    if (colour) t.style.background = colour;
    return t;
  };
  if (!w) return [tile('–', null), tile('–', null), tile('–', null), el('span')];
  const snow = w.snowCm >= 0.5 ? formatCm(w.snowCm) : w.snowCm >= 0.05 ? 'tr' : w.rainMm >= 0.5 ? formatMm(w.rainMm) : '0';
  const snowColour = w.snowCm >= 0.05 ? precipColour('snow', Math.max(0.3, w.snowCm / 3)) : w.rainMm >= 0.5 ? precipColour('rain', w.rainMm / 3) : null;
  return [
    tile(Number.isFinite(w.temp) ? formatDegrees(w.temp, false) : '–', Number.isFinite(w.temp) ? css(rampColor(TEMP_RAMP, w.temp)) : null),
    tile(snow, snowColour, snowColour ? '' : ' route-tile-none'),
    tile(Number.isFinite(w.wind) ? formatSpeed(w.wind, false) : '–', Number.isFinite(w.wind) ? css(rampColor(WIND_RAMP, w.wind)) : null),
    w.watch ? tile(w.watch, 'var(--warning)', ' route-tile-watch') : el('span'),
  ];
}
