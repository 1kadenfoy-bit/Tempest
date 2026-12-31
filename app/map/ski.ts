// Ski resorts (the Map panel's switch): runs drawn as wide as they are on the
// ground in their difficulty's colour, red lifts with their towers, and each
// resort's ground lightened, over any layer (Kaden, Dec 22 2026, version A of
// the mockup). Every downhill resort in the world, from OpenStreetMap through
// OpenSkiMap, in the files tools/build-ski.mjs makes (public/ski/). Nothing is
// asked for until the switch is on; from FETCH_ZOOM the squares on screen are
// read, and each is kept on the phone, so a resort seen once shows without signal.
//
// Inside a resort trails and small roads step aside (app/map/clearing.ts), and
// the contour lines fade while the view is on one.
//
// A tap on a lift shows its length, climb and top; a tap on a resort's name
// its lifts, heights and what the colours mean.
import { siteFile } from '../data/site-files';
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { onScreen } from './on-screen';
import {
  EXPERT_STRIPE, GRADES, LIFT_COLOUR, RUN_COLOURS, SKI_EDGE, SNOW_COLOUR, cellsFor, liftKind, oneName, towers, unpackLine,
  type AreaRow, type Lngs, type LiftRow, type SkiCell, type SkiIndex,
} from '../../core/ski/ski';
import { bboxOfRings } from '../../core/avalanche/ates';
import { formatDistance, formatElevation } from '../../core/units/format';
import { fetchKeptBytes } from '../data/kept-fetch';
import { savedOnlyActive } from '../data/connection';
import { openPanel } from '../shell/panel';
import { anchorAt } from '../avalanche/dom';
import { el } from '../shell/dom';
import { overGround } from './drape-keeper';
import { L } from './layer-ids';
import { mapSettings } from './map-settings';
import { setClearing } from './clearing';

/** Resorts are read and drawn from here. */
const FETCH_ZOOM = 8.5;
const RUN_ZOOM = 9.5;
/** Closer than this the lifts are named, not the resort. */
const NAMES_UNTIL = 13;
/** Squares held in memory. */
const MAX_HELD = 12;
const FRESH_MS = 30 * 24 * 3_600_000;
/** The contour lines' strength while the view is on a resort. */
const CONTOURS_INSIDE = 0.3;
const FONT = ['Noto Sans Medium'];
const PILL = 'ski-lift-pill';

type Props = { k: 'snow' | 'name' | 'run' | 'surface' | 'lift' | 'tower' | 'station'; n?: string; g?: number; i?: number };
type Feature = GeoJSON.Feature<GeoJSON.Geometry, Props>;
interface Area { row: AreaRow; rings: Lngs[][]; box: [number, number, number, number] }
interface Held { features: Feature[]; areas: Area[]; lifts: { row: LiftRow; line: Lngs[] }[]; from: number }

const only = (k: Props['k']): FilterSpecification => ['==', ['get', 'k'], k];

/** `changed`: other resorts are named on the map, or none are. */
export function setupSki(map: MapLibreMap, changed: () => void) {
  let index: Set<string> | null = null;
  let indexAsked: Promise<void> | null = null;
  const held = new Map<string, Held>();
  const asking = new Set<string>();
  const failed = new Set<string>();
  let nextId = 1;
  let added = false;
  let drawn = '';
  let cleared = '';
  let quiet = false;
  let picked: number | null = null;

  const on = () => mapSettings.get().skiLifts;

  function askIndex(): Promise<void> {
    return (indexAsked ??= (async () => {
      try {
        const res = await fetch(siteFile('ski/index.json'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        index = new Set(((await res.json()) as SkiIndex).cells);
      } catch (err) {
        console.warn('no ski resorts', err);
        indexAsked = null;
      }
    })());
  }

  function unpack(cell: SkiCell): Held {
    const features: Feature[] = [];
    const put = (properties: Props, geometry: GeoJSON.Geometry, id?: number) => features.push({ type: 'Feature', properties, geometry, ...(id ? { id } : {}) });
    const areas = cell.areas.map((r): Area => {
      const row: AreaRow = [...r];
      row[0] = oneName(row[0]);
      const rings = row[6].map(unpackLine);
      put({ k: 'snow' }, { type: 'MultiPolygon', coordinates: rings.map((r) => [r]) });
      return { row, rings, box: bboxOfRings([rings]) as Area['box'] };
    });
    for (const [names, grade, surface, ...lines] of cell.runs) {
      const name = oneName(names);
      if (surface) put({ k: 'surface', n: name, g: grade }, { type: 'Polygon', coordinates: lines.map(unpackLine) });
      else for (const l of lines) put({ k: 'run', n: name, g: grade }, { type: 'LineString', coordinates: unpackLine(l) });
    }
    const from = nextId;
    const lifts = cell.lifts.map((r) => { const row: LiftRow = [...r]; row[0] = oneName(row[0]); return { row, line: unpackLine(row[6]) }; });
    nextId += lifts.length;
    lifts.forEach(({ row, line }, j) => {
      const id = from + j;
      put({ k: 'lift', n: row[0], i: id }, { type: 'LineString', coordinates: line }, id);
      if (row[1] !== 'magic_carpet' && row[1] !== 'rope_tow') put({ k: 'tower', i: id }, { type: 'MultiLineString', coordinates: towers(line) });
      put({ k: 'station', i: id }, { type: 'MultiPoint', coordinates: [line[0]!, line.at(-1)!] });
    });
    // Names last: a resort's name gives way to nothing of its own.
    for (const a of areas) if (a.row[0]) put({ k: 'name', n: a.row[0], g: -a.row[5] }, { type: 'Point', coordinates: [a.row[1], a.row[2]] });
    return { features, areas, lifts, from };
  }

  async function ask(cell: string): Promise<void> {
    asking.add(cell);
    try {
      const got = await fetchKeptBytes(siteFile(`ski/${cell}.json`), `ski-${cell}`, FRESH_MS, !savedOnlyActive());
      if (got) held.set(cell, unpack(JSON.parse(new TextDecoder().decode(got.bytes)) as SkiCell));
      else failed.add(cell);
    } catch (err) {
      console.warn(`no ski resorts in ${cell}`, err);
      failed.add(cell);
    } finally {
      asking.delete(cell);
      if (on()) draw();
    }
  }

  function wanted(): string[] {
    if (!index || map.getZoom() < FETCH_ZOOM) return [];
    const b = onScreen(map);
    return cellsFor([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).filter((c) => index!.has(c)).slice(0, MAX_HELD);
  }

  /** Reads what the view needs and is not held; drops the longest unused beyond MAX_HELD. */
  function want() {
    if (!on() || !added) return;
    if (!index) { void askIndex().then(() => { if (index) want(); }); return; }
    const cells = wanted();
    for (const c of cells) {
      const h = held.get(c);
      if (h) { held.delete(c); held.set(c, h); } else if (!asking.has(c) && !failed.has(c)) void ask(c);
    }
    for (const c of held.keys()) if (held.size > MAX_HELD && !cells.includes(c)) held.delete(c);
    draw();
  }

  function draw() {
    const key = [...held.keys()].sort().join(' ');
    if (key !== drawn) {
      drawn = key;
      (map.getSource('ski') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [...held.values()].flatMap((h) => h.features) });
    }
    document.body.dataset.ski = [...held.keys()].join(' ');
    clear();
  }

  /** The resorts held take their ground from the trails and small roads; the contour lines fade while the view is on one. */
  function clear() {
    const areas = on() ? [...held.values()].flatMap((h) => h.areas) : [];
    const key = on() ? drawn : '';
    if (key !== cleared) {
      cleared = key;
      setClearing(areas.flatMap((a) => a.rings));
      map.refreshTiles('protomaps');
      changed();
    }
    const c = map.getCenter();
    const inside = map.getZoom() >= 11 && areas.some(({ box }) => c.lng > box[0] && c.lng < box[2] && c.lat > box[1] && c.lat < box[3]);
    if (inside !== quiet && map.getLayer(L.contours)) { quiet = inside; map.setPaintProperty(L.contours, 'line-opacity', inside ? CONTOURS_INSIDE : 1); }
    document.body.dataset.skiInside = String(inside);
  }

  /** The lift names' plate: the lift's red with a pale edge, stretched to the name. */
  function pill(): ImageData {
    const c = document.createElement('canvas');
    c.width = c.height = 36;
    const g = c.getContext('2d')!;
    g.beginPath(); g.roundRect(1, 1, 34, 34, 12);
    g.fillStyle = LIFT_COLOUR; g.fill();
    g.strokeStyle = SKI_EDGE; g.lineWidth = 2.5; g.stroke();
    return g.getImageData(0, 0, 36, 36);
  }

  /** `ground`: under this layer the snow goes (below the weather, so its colours stay true); `lines`: under the labels. */
  function addLayers(ground?: string, lines?: string) {
    const hidden = { visibility: 'none' as const };
    const round = { ...hidden, 'line-cap': 'round' as const, 'line-join': 'round' as const };
    const colour: ExpressionSpecification = ['match', ['get', 'g'], ...GRADES.slice(0, -1).flatMap((g, i) => [i, RUN_COLOURS[g]]), RUN_COLOURS.unknown] as unknown as ExpressionSpecification;
    /** So many metres on the ground (at 50° north), never thinner than `least` pixels. */
    const wide = (m: number, least: number): ExpressionSpecification => ['interpolate', ['exponential', 2], ['zoom'], 10, Math.max(least * 0.55, m / 49), 12, Math.max(least, m / 12.3), 16, m / 0.77, 20, m / 0.048];
    const byZoom = (...stops: number[]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops] as unknown as ExpressionSpecification;
    map.addImage(PILL, pill(), { pixelRatio: 2, stretchX: [[14, 22]], stretchY: [[14, 22]], content: [7, 4, 29, 32] });
    map.addSource('ski', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, maxzoom: 14 });
    const src = { source: 'ski' };
    map.addLayer({ ...src, id: 'ski-snow', type: 'fill', minzoom: FETCH_ZOOM, filter: only('snow'), layout: hidden, paint: { 'fill-color': SNOW_COLOUR, 'fill-opacity': 0.34 } }, ground);
    map.addLayer({ ...src, id: 'ski-edge', type: 'line', minzoom: FETCH_ZOOM, filter: only('snow'), layout: round, paint: { 'line-color': SKI_EDGE, 'line-width': byZoom(9, 1, 12, 1.6), 'line-opacity': 0.9 } }, lines);
    map.addLayer({ ...src, id: 'ski-surface', type: 'fill', minzoom: RUN_ZOOM, filter: only('surface'), layout: hidden, paint: { 'fill-color': colour, 'fill-opacity': 0.35 } }, lines);
    map.addLayer({ ...src, id: 'ski-run-edge', type: 'line', minzoom: RUN_ZOOM, filter: only('run'), layout: round, paint: { 'line-color': SKI_EDGE, 'line-width': wide(50, 2.6), 'line-opacity': 0.95 } }, lines);
    map.addLayer({ ...src, id: 'ski-run', type: 'line', minzoom: RUN_ZOOM, filter: only('run'), layout: round, paint: { 'line-color': colour, 'line-width': wide(38, 1.6) } }, lines);
    map.addLayer({ ...src, id: 'ski-run-expert', type: 'line', minzoom: 12.8, filter: ['all', only('run'), ['==', ['get', 'g'], GRADES.indexOf('expert')]] as FilterSpecification, layout: { ...hidden, 'line-join': 'round' }, paint: { 'line-color': EXPERT_STRIPE, 'line-width': wide(9, 1), 'line-dasharray': [3, 2.4] } }, lines);
    map.addLayer({ ...src, id: 'ski-lift-edge', type: 'line', minzoom: RUN_ZOOM, filter: only('lift'), layout: round, paint: { 'line-color': SKI_EDGE } }, lines);
    map.addLayer({ ...src, id: L.skiLifts, type: 'line', minzoom: RUN_ZOOM, filter: only('lift'), layout: round, paint: { 'line-color': LIFT_COLOUR } }, lines);
    map.addLayer({ ...src, id: 'ski-tower', type: 'line', minzoom: 12.6, filter: only('tower'), layout: hidden, paint: { 'line-color': LIFT_COLOUR, 'line-width': byZoom(12.6, 1.4, 15, 3) } }, lines);
    // Marks and names go over every line on the ground (app/map/drape-keeper.ts).
    const labels = overGround(map, lines);
    map.addLayer({ ...src, id: 'ski-station', type: 'circle', minzoom: RUN_ZOOM, filter: only('station'), layout: hidden, paint: { 'circle-color': SKI_EDGE, 'circle-radius': byZoom(10, 1.6, 12, 3.4, 15, 7), 'circle-stroke-color': LIFT_COLOUR, 'circle-stroke-width': byZoom(10, 1.2, 15, 3) } }, labels);
    map.addLayer({
      ...src, id: 'ski-run-names', type: 'symbol', minzoom: 13.6, filter: ['all', only('run'), ['!=', ['get', 'n'], '']] as FilterSpecification,
      layout: { ...hidden, 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 12, 'symbol-spacing': 280 },
      paint: { 'text-color': SKI_EDGE, 'text-halo-color': colour, 'text-halo-width': 1.6 },
    });
    map.addLayer({
      ...src, id: L.skiLiftNames, type: 'symbol', minzoom: 12, filter: ['all', only('lift'), ['!=', ['get', 'n'], '']] as FilterSpecification,
      layout: {
        ...hidden, 'symbol-placement': 'line-center', 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport',
        'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11.5, 'icon-image': PILL, 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 4, 2, 4], 'text-padding': 5,
        'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.4,
      },
      paint: { 'text-color': SKI_EDGE },
    });
    map.addLayer({
      ...src, id: 'ski-names', type: 'symbol', minzoom: FETCH_ZOOM, maxzoom: NAMES_UNTIL, filter: only('name'),
      layout: { ...hidden, 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 13, 'text-max-width': 8, 'symbol-sort-key': ['get', 'g'] },
      paint: { 'text-color': RUN_COLOURS.advanced, 'text-halo-color': SKI_EDGE, 'text-halo-width': 2 },
    });
    added = true;
    pick(null);
    sync();
  }

  /** Marks one lift, the others stepping back; null marks none. */
  function pick(id: number | null) {
    picked = id;
    const is = ['==', ['get', 'i'], id ?? -1] as ExpressionSpecification;
    const faded = (v: number): ExpressionSpecification | number => (id === null ? 1 : ['case', is, 1, v]);
    const width = (...s: [number, number][]) => ['interpolate', ['linear'], ['zoom'], ...s.flatMap(([z, w]) => [z, ['case', is, w * 1.9, w]])] as unknown as ExpressionSpecification;
    map.setPaintProperty(L.skiLifts, 'line-width', width([10, 1.8], [12, 3.2], [15, 5]));
    map.setPaintProperty('ski-lift-edge', 'line-width', width([10, 3.5], [12, 6], [15, 9]));
    for (const l of [L.skiLifts, 'ski-lift-edge', 'ski-tower']) map.setPaintProperty(l, 'line-opacity', faded(0.45));
    map.setPaintProperty('ski-station', 'circle-opacity', faded(0.45));
    map.setPaintProperty('ski-station', 'circle-stroke-opacity', faded(0.45));
    for (const p of ['icon-opacity', 'text-opacity'] as const) map.setPaintProperty(L.skiLiftNames, p, faded(0.5));
  }

  const LAYERS = ['ski-snow', 'ski-edge', 'ski-surface', 'ski-run-edge', 'ski-run', 'ski-run-expert', 'ski-lift-edge', L.skiLifts, 'ski-tower', 'ski-station', 'ski-run-names', L.skiLiftNames, 'ski-names'];

  let was: boolean | null = null;
  function sync() {
    if (!added || on() === was) return;
    was = on();
    for (const id of LAYERS) map.setLayoutProperty(id, 'visibility', was ? 'visible' : 'none');
    failed.clear();
    if (was) want();
    else { delete document.body.dataset.ski; clear(); }
  }
  mapSettings.onChange(sync);
  map.on('moveend', want);
  window.addEventListener('online', () => { failed.clear(); want(); });

  // ---- Taps ----

  function facts(rows: [string, string][]): HTMLElement {
    const dl = el('dl', 'avy-facts');
    for (const [k, v] of rows) dl.append(el('dt', '', k), el('dd', '', v));
    const g = el('div', 'group');
    g.append(dl);
    return g;
  }
  const note = () => el('p', 'panel-note', 'From OpenStreetMap, gathered by OpenSkiMap. It does not say what is open today: check with the resort.');
  const heights = (lo: number | null, hi: number | null) => (lo === null || hi === null ? '–' : `${formatElevation(lo)} to ${formatElevation(hi)}`);

  /** What each colour on the map means. */
  function key(): HTMLElement {
    const box = el('div', 'legend ski-key');
    const item = (name: string, colour: string, stripe = false) => {
      const s = el('span', 'ski-swatch');
      s.style.background = stripe ? `repeating-linear-gradient(90deg, ${EXPERT_STRIPE} 0 5px, ${colour} 5px 9px)` : colour;
      const i = el('span', 'legend-item');
      i.append(s, el('span', '', name));
      box.append(i);
    };
    item('Easy', RUN_COLOURS.easy); item('Intermediate', RUN_COLOURS.intermediate); item('Advanced', RUN_COLOURS.advanced);
    item('Expert', RUN_COLOURS.expert, true); item('Not graded', RUN_COLOURS.unknown); item('Lift', LIFT_COLOUR);
    const g = el('div', 'group');
    g.append(el('span', 'group-title', 'Runs and lifts'), box);
    return g;
  }

  /** A tap while the switch is on: true when it was on a lift or a resort's name and its panel opened. */
  function tapped(point: { x: number; y: number }): boolean {
    if (!on() || !added || map.getZoom() < FETCH_ZOOM) return false;
    const r = map.getContainer().getBoundingClientRect();
    const around = (d: number): [[number, number], [number, number]] => [[point.x - d, point.y - d], [point.x + d, point.y + d]];
    const hit = map.queryRenderedFeatures(around(4), { layers: [L.skiLiftNames] })[0] ?? (map.getZoom() >= 11 ? map.queryRenderedFeatures(around(12), { layers: [L.skiLifts] })[0] : undefined);
    const id = hit?.properties.i as number | undefined;
    const home = id === undefined ? undefined : [...held.values()].find((h) => id >= h.from && id < h.from + h.lifts.length);
    if (home && id !== undefined) {
      const [name, type, area, length, lo, hi] = home.lifts[id - home.from]!.row;
      const body = el('div', 'panel-groups ski-panel');
      body.append(facts([['Length', formatDistance(length / 1000)], ['Climb', lo === null || hi === null ? '–' : formatElevation(hi - lo)], ['Top', hi === null ? '–' : formatElevation(hi)]]), note());
      const origin = anchorAt(r.left + point.x, r.top + point.y);
      pick(id);
      openPanel({ origin, title: name || liftKind(type), caption: [name ? liftKind(type) : 'Lift', area].filter(Boolean).join(' · '), body, onClose: () => { origin.remove(); if (picked === id) pick(null); } });
      document.body.dataset.skiPanel = 'lift';
      return true;
    }
    const label = map.queryRenderedFeatures(around(6), { layers: ['ski-names'] })[0];
    const named = label && [...held.values()].flatMap((h) => h.areas).find((a) => a.row[0] === label.properties.n);
    if (!named) return false;
    const [name, , , lo, hi, lifts] = named.row;
    const body = el('div', 'panel-groups ski-panel');
    body.append(facts([['Lifts', String(lifts)], ['Bottom to top', heights(lo, hi)]]), key(), note());
    const origin = anchorAt(r.left + point.x, r.top + point.y);
    openPanel({ origin, title: name, caption: 'Ski resort', body, onClose: () => origin.remove() });
    document.body.dataset.skiPanel = 'resort';
    return true;
  }

  /** The resorts' names on the map at this zoom, and where they stand. */
  function names(): { name: string; lng: number; lat: number }[] {
    const zoom = map.getZoom();
    if (!on() || zoom < FETCH_ZOOM || zoom >= NAMES_UNTIL) return [];
    return [...held.values()].flatMap((h) => h.areas).filter((a) => a.row[0]).map(({ row }) => ({ name: row[0], lng: row[1], lat: row[2] }));
  }

  return { addLayers, tapped, names };
}
