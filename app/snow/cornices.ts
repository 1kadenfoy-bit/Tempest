// Cornices on the Snow layer (Kaden, Dec 25 2026: "when in the snow layer the
// cornices show and then have a label on them as a warning. When you click the
// label it shows the" card). Around the middle of the view: the edges in the
// ground where one can hang (core/snow/cornice.ts), the last month's wind over
// them (core/snow/cornice-load.ts), a 3D lip of snow on those the wind has
// loaded (render/effects/cornice-layer.ts), and a label on the nearest few.
//
// It is an estimate, and the card says so: "likely", never a size or a line
// that is safe to walk, and an edge without one may have one all the same.
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import type { PointSeries, VariableName } from '../../core/vocabulary';
import { corniceAt, corniceFacts, LOOK_BACK_DAYS, windLoad, type WindLoad } from '../../core/snow/cornice-load';
import type { Edge } from '../../core/snow/cornice';
import { bandsAt } from '../../core/elevation/bands';
import { latOf, lonOf, metresPerPoint, mercX, mercY } from '../../core/geo/mercator';
import { metresApart, roomFor, type Box } from '../../core/geo/tags';
import { fetchApiSeries } from '../../adapters/openmeteo-api/point-series';
import { CorniceLayer, type CorniceLine } from '../../render/effects/cornice-layer';
import { cachedFetch, MAP_MAX_WAIT } from '../data/api-cache';
import { failureReason } from '../data/kept-fetch';
import { elevationMosaic } from '../map/elevation';
import { rgb } from '../map/landscape-colours';
import { maplibregl } from '../map/maplibre';
import { roomForTags, TAG_TALL } from '../map/peaks';
import { mapSun } from '../map/sun';
import { TERRAIN_3D_SOURCE } from '../map/terrain';
import { canvasFont, el } from '../shell/dom';
import { icons } from '../shell/icons';
import { openPanel } from '../shell/panel';
import { corniceCard } from './cornice-card';
import type { Weather } from './map-snow';
import { findEdges } from './worker';

/** From this zoom they show: further out a ridge is a hair on the screen, and the map is a globe. */
const FROM_ZOOM = 11;
/** The country looked over: this far from its middle to each side (km), looked over again once the view's middle is this far off. */
const REACH_KM = 6, AGAIN_KM = 2.5;
/** Terrain at this zoom, about 12 m a cell in BC, is had everywhere. */
const HEIGHTS_ZOOM = 12;
/** The wind is asked for at fixed places this far apart (degrees of latitude and longitude), so a small move asks nothing. */
const APART = [0.25, 0.4] as const;
const LEVELS = [925, 850, 700] as const;
const NEEDS = [
  'precipitation', 'temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_direction_10m',
  ...LEVELS.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`]),
] as VariableName[];
/** Heights the wind is worked out at (m apart). */
const RUNG_M = 200;
/** A cornice is at least this many points long (12 m apart), and this long on screen (px); it carries on over a gap this long; so many points are drawn at most. */
const SHORTEST = 7, SHORTEST_PX = 26, APART_M = 12, GAP = 4, MOST_POINTS = 1500;
/** Labels at once, how far apart they stand (px), and the space around one. */
const MOST_TAGS = 3, TAGS_APART = 110, GAP_PX = 6;
/** After the service said no, it is not asked again before this. */
const AGAIN_MS = 60_000;
const DAY = 86_400_000;

export interface CorniceOptions {
  weather(): Weather | null;
  /** The pin's own weather, for a view the service gives no month of wind for, and the model's ground there. */
  pin(): { series: PointSeries; ground: number } | null;
  /** How deep the snow lies on the map at a place (cm); NaN where that is not known. */
  depth(lng: number, lat: number): number;
  /** Others stand on the map: its tags are to be placed again (label() places these). */
  changed(): void;
}

/** `ground`: how high the country stands on the whole, as the model's own ground there. */
interface Found { lng: number; lat: number; ground: number; edges: (CorniceLine & { z: Float32Array; drop: Float32Array })[] }
export interface Shown { line: CorniceLine; z: number[]; drop: number[]; growing: boolean }
interface Tag { spot: { lng: number; lat: number }; growing: boolean; marker: Marker; pill: HTMLElement }

export function setupCornices(map: MapLibreMap, opts: CorniceOptions) {
  const layer = new CorniceLayer();
  let on = false, cursor: Date | null = null;
  let found: Found | null = null, looking = '';
  let load: WindLoad | null = null, loadKey = '', refused = 0;
  let shown: Shown[] = [], said = '';
  let tags: Tag[] = [];
  const pen = document.createElement('canvas').getContext('2d')!;
  const mid = <T,>(a: ArrayLike<T>): T => a[a.length >> 1]!;

  /** The edges around the middle of the view. */
  async function look(): Promise<void> {
    const c = map.getCenter().wrap();
    if (found && metresApart(found, c) < AGAIN_KM * 1000) return;
    const key = `${c.lng.toFixed(3)},${c.lat.toFixed(3)}`;
    if (key === looking) return;
    looking = key;
    try {
      const up = REACH_KM / 111.32, side = up / Math.cos((c.lat * Math.PI) / 180), box: [number, number, number, number] = [c.lng - side, c.lat - up, c.lng + side, c.lat + up];
      const m = await elevationMosaic(box, HEIGHTS_ZOOM), cell = (m.merc[2] - m.merc[0]) / m.width;
      // The mosaic is whole tiles: only the box's own part of it is gone over.
      const x0 = Math.max(0, Math.floor((mercX(box[0]) - m.merc[0]) / cell)), y0 = Math.max(0, Math.floor((mercY(box[3]) - m.merc[1]) / cell));
      const width = Math.min(m.width - x0, Math.ceil((mercX(box[2]) - mercX(box[0])) / cell)), height = Math.min(m.height - y0, Math.ceil((mercY(box[1]) - mercY(box[3])) / cell));
      const data = new Float32Array(width * height);
      for (let y = 0; y < height; y++) data.set(m.data.subarray((y0 + y) * m.width + x0, (y0 + y) * m.width + x0 + width), y * width);
      let sum = 0;
      for (const h of data) sum += Math.max(0, h);
      const ground = sum / data.length, bands = bandsAt(c.lat, c.lng);
      const edges = await findEdges({ data, width, height, step: cell * 40_075_016.686 * Math.cos((c.lat * Math.PI) / 180) }, (bands.valleyTop + bands.alpineBottom) / 2);
      if (key !== looking) return;
      const place = (e: Edge) => ({
        lng: Array.from(e.x, (x) => lonOf(m.merc[0] + (x0 + x + 0.5) * cell)), lat: Array.from(e.y, (y) => latOf(m.merc[1] + (y0 + y + 0.5) * cell)),
        east: [...e.east], north: [...e.north], z: e.z, drop: e.drop,
      });
      found = { lng: c.lng, lat: c.lat, ground, edges: edges.map(place) };
      // Its own wind reaches to the heights here.
      loadKey = '';
      await wind();
    } catch (err) {
      console.warn('no ridges looked over for cornices', err);
    } finally {
      if (key === looking) looking = '';
    }
  }

  /** The last month's wind and snow here, and the forecast's; without it, the pin's own few days where the pin is near. */
  async function wind(): Promise<void> {
    const w = opts.weather();
    if (!found || !found.edges.length) { choose(); return; }
    const here = found, spot = { lat: Math.round(here.lat / APART[0]) * APART[0], lon: Math.round(here.lng / APART[1]) * APART[1] };
    const key = w ? `${w.model}|${w.run.toISOString()}|${spot.lat.toFixed(2)},${spot.lon.toFixed(2)}` : 'pin';
    if (key === loadKey) { choose(); return; }
    const all = here.edges.flatMap((e) => [...e.z]), low = all.reduce((a, b) => Math.min(a, b), Infinity), high = all.reduce((a, b) => Math.max(a, b), 0);
    const heights = Array.from({ length: Math.ceil((high - low) / RUNG_M) + 1 }, (_, k) => low + k * RUNG_M);
    let series: PointSeries | null = null, ground = 0;
    if (w && Date.now() > refused) {
      const from = new Date(Math.floor(w.from.getTime() / DAY) * DAY - (LOOK_BACK_DAYS - 2) * DAY), times: Date[] = [];
      for (let t = from.getTime(); t <= w.to.getTime(); t += 3_600_000) times.push(new Date(t));
      try {
        series = (await fetchApiSeries(w.model, w.run, NEEDS, [spot], times, cachedFetch(w.run, MAP_MAX_WAIT), [from, w.to]))[0]!;
        ground = here.ground;
      } catch (err) {
        refused = Date.now() + AGAIN_MS;
        console.warn('no month of wind for cornices', failureReason(err));
      }
    }
    if (here !== found) return;
    const pin = opts.pin();
    if (!series && pin && metresApart({ lng: pin.series.lon, lat: pin.series.lat }, here) < 40_000) { series = pin.series; ground = pin.ground; }
    load = series ? windLoad(series, heights, ground) : null;
    loadKey = load && w ? key : '';
    document.body.dataset.corniceWind = !load ? 'none' : series === pin?.series ? 'pin' : 'month';
    choose();
  }

  /** Which edges have one at the time looked at. */
  function choose(): void {
    const t = cursor?.getTime(), next: Shown[] = [], shortest = Math.max(SHORTEST, (SHORTEST_PX * metresPerPoint(map.getZoom(), map.getCenter().lat)) / APART_M);
    if (on && found && load && t !== undefined && map.getZoom() >= FROM_ZOOM) {
      for (const e of found.edges) {
        const n = e.lng.length;
        const is = e.lng.map((lng, i) => corniceAt(load!, e.east[i]!, e.north[i]!, e.z[i]!, opts.depth(lng, e.lat[i]!), t));
        for (let i = 0; i < n; i++) {
          if (is[i] === 'none') continue;
          let end = i, growing = 0;
          for (let q = i; q < n && q - end <= GAP; q++) if (is[q] !== 'none') { end = q; if (is[q] === 'growing') growing++; }
          const cut = <T,>(a: ArrayLike<T>): T[] => Array.prototype.slice.call(a, i, end + 1) as T[];
          if (end - i + 1 >= shortest) next.push({ line: { lng: cut(e.lng), lat: cut(e.lat), east: cut(e.east), north: cut(e.north) }, z: cut(e.z), drop: cut(e.drop), growing: growing * 2 > end - i + 1 });
          i = end;
        }
      }
      const c = map.getCenter(), away = (s: Shown) => metresApart(c, { lng: mid(s.line.lng), lat: mid(s.line.lat) });
      next.sort((a, b) => away(a) - away(b));
      let points = 0;
      const last = next.findIndex((s) => (points += s.z.length) > MOST_POINTS);
      if (last >= 0) next.length = last;
    }
    const key = next.map((s) => `${s.line.lng[0]!.toFixed(5)},${s.line.lat[0]!.toFixed(5)},${s.z.length},${s.growing}`).sort().join(' ');
    const other = key !== said;
    if (other) {
      said = key;
      shown = next;
      layer.set(shown.map((s) => s.line));
      light();
    }
    document.body.dataset.cornices = String(shown.length);
    if (!shown.length) clear();
    if (other) opts.changed();
  }

  function light(): void {
    const sun = mapSun.light(), up = sun && sun.altitude > 0 ? sun : { azimuth: 335, altitude: 45 };
    const a = (up.azimuth * Math.PI) / 180, h = (Math.max(12, up.altitude) * Math.PI) / 180;
    layer.setLook({ light: [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)], night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0 });
  }

  // ---- the labels
  const words = (growing: boolean) => (growing ? 'Cornice growing' : 'Cornice likely');
  const drop = (t: Tag) => t.marker.remove();

  const clear = () => { tags.forEach(drop); tags = []; document.body.dataset.corniceTags = '0'; };

  /** A label on the nearest few, clear of the pin's and each other; the peaks' take the room left. Says what room they took. */
  function label(): Box[] {
    if (!shown.length) return [];
    const { area, taken } = roomForTags();
    pen.font = canvasFont(600, 14, 'body');
    const next: { spot: Tag['spot']; growing: boolean; left: number; below: boolean }[] = [], boxes: Box[] = [];
    for (const s of shown) {
      if (next.length === MOST_TAGS) break;
      const wide = pen.measureText(words(s.growing)).width + 58;
      // Its middle, or the point nearest to it with room for the label.
      const n = s.z.length, order = Array.from({ length: n }, (_, i) => i).filter((i) => i % 3 === (n >> 1) % 3).sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2));
      // Over it, or hanging under it where the top of the screen is in the way.
      for (const [i, below] of [false, true].flatMap((under) => order.map((k) => [k, under] as const))) {
        const spot = { lng: s.line.lng[i]!, lat: s.line.lat[i]! }, at = map.project([spot.lng, spot.lat]);
        if (boxes.some((b) => Math.hypot((b.x0 + b.x1) / 2 - at.x, (b.y0 + b.y1) / 2 - at.y) < TAGS_APART)) continue;
        // Behind a nearer mountain, the ground at that point of the picture is another place.
        if (metresApart(map.unproject([at.x, at.y]), spot) > 120) continue;
        if (below && at.y < area.y0) continue;
        const box = roomFor({ x: at.x, y: below ? at.y + TAG_TALL : at.y }, wide, TAG_TALL, area, [...taken, ...boxes], GAP_PX);
        if (!box) continue;
        boxes.push(box);
        next.push({ spot, growing: s.growing, left: box.x0 - at.x, below });
        break;
      }
    }
    const same = (a: Tag['spot'], b: Tag['spot']) => a.lng === b.lng && a.lat === b.lat;
    for (const t of tags) if (!next.some((k) => same(k.spot, t.spot) && k.growing === t.growing)) drop(t);
    tags = next.map(({ spot, growing, left, below }) => {
      const t = tags.find((k) => same(k.spot, spot) && k.growing === growing) ?? make(spot, growing);
      t.pill.style.left = `${Math.round(left + 8)}px`;
      t.marker.getElement().classList.toggle('below', below);
      return t;
    });
    document.body.dataset.corniceTags = String(tags.length);
    return boxes;
  }

  function make(spot: Tag['spot'], growing: boolean): Tag {
    const root = el('div', 'pin peak-tag cornice-tag'), pill = el('button', 'peak-label'), mark = el('span', 'value-chip cornice-mark');
    mark.innerHTML = icons.warning;
    pill.append(mark, el('span', 'pin-name', words(growing)));
    root.append(pill);
    return { spot, growing, pill, marker: new maplibregl.Marker({ element: root, anchor: 'center' }).setLngLat([spot.lng, spot.lat]).addTo(map) };
  }

  /** Opens the card of the cornice a label stands on. */
  function open(t: Tag): void {
    const s = shown.find((x) => x.line.lng.includes(t.spot.lng) && x.line.lat.includes(t.spot.lat));
    if (!s || !load || !cursor) return;
    const i = s.line.lng.indexOf(t.spot.lng), east = s.line.east[i]!, north = s.line.north[i]!, z = s.z[i]!;
    const facts = corniceFacts(load, east, north, z, cursor.getTime(), s.growing);
    const card = corniceCard({ growing: s.growing, east, north, height: z, drop: s.drop[i]!, facts, days: (load.times.at(-1)!.getTime() - load.times[0]!.getTime()) / DAY >= LOOK_BACK_DAYS - 3 ? LOOK_BACK_DAYS : 2 });
    openPanel({ origin: t.pill, ...card });
  }

  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(refresh, 250); };
  function refresh(): void {
    if (!on || !cursor) return;
    if (map.getZoom() < FROM_ZOOM) { choose(); return; }
    choose();
    void look().then(() => wind());
  }
  map.on('sourcedata', (e) => { if (on && e.sourceId === TERRAIN_3D_SOURCE && e.tile) layer.groundChanged(); });

  return {
    addLayer(before?: string) { map.addLayer(layer, before); },
    /** The layer is on screen or not, at this time; new snow on the map or a rest of the map calls it too. */
    update(isOn: boolean, t: Date | null) {
      const was = on;
      on = isOn && t !== null;
      cursor = t;
      if (on) soon();
      else if (was) { clearTimeout(timer); choose(); found = null; load = null; loadKey = ''; }
    },
    /** The time moved, or other snow lies on the map: the edges and the wind stay. */
    again(t: Date | null) { cursor = t; if (on) choose(); },
    /** Places the labels, before the peaks' tags. */
    label,
    hit(target: EventTarget | null): boolean {
      const t = target instanceof Node ? tags.find((x) => x.marker.getElement().contains(target)) : undefined;
      if (t) open(t);
      return Boolean(t);
    },
  };
}
