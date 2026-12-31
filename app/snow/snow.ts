// The Snow layer's wiring: the snow at the pin's place (its start, the slope
// and the model's ground there; the layer runs the pin's own weather over
// them), and the map's colours. Zoomed in, every square's snow is worked out
// from the real terrain (map-snow.ts); around that box and zoomed out, the
// forecast's own snow depth is drawn. It hands what it holds to the layer
// through core/snow/state; the layer never sees a provider.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { snowDrawField, snowRenderStyle } from '../../layers/snow';
import type { PinData, PlaceValue } from '../../layers/contract';
import { TypedRateLayer } from '../../render/grid-gl/typed-rate-layer';
import { FLAT, type Slope } from '../../core/snow/budget';
import { depthAt, STATION_KM } from '../../core/snow/ground-depth';
import { barHolding } from '../../core/snow/place';
import { mapSlice, type SnowMap } from '../../core/snow/map';
import { setSnowState, snowState } from '../../core/snow/state';
import { gridRequests, type GridRequest } from '../../core/geo/grid-request';
import { dayStart } from '../../core/time/window';
import { onScreen } from '../map/on-screen';
import { elevationAt } from '../map/elevation';
import { snowSpan, type SnowSpan } from '../weather/snow-depth';
import { savedOnlyActive } from '../data/connection';
import { failureReason } from '../data/kept-fetch';
import { mapSnow, type Weather } from './map-snow';
import { setupCornices } from './cornices';
import { snowStart } from './start';
import './cornice.css';

type Box = [number, number, number, number];

export interface SnowOptions {
  settings(): Record<string, string | boolean>;
  pin(): { lat: number; lon: number; elevation: number | null } | null;
  pinData(): PinData;
  /** Hours one bar of the card covers. */
  barHours(): number;
  /** The weather to ask for around the map, or null before any run is known. */
  weather(): Weather | null;
  /** The model's own ground at the pin (m). */
  ground(lon: number, lat: number): Promise<number>;
  /** New values at the pin: the readout, chart and details redraw. */
  onData(): void;
  /** New values on the map: the peaks say theirs. */
  onDrawn(): void;
  /** The cornices changed: the tags on the map are to be placed again. */
  tagsChanged(): void;
}

/** From this zoom the terrain's own snow is worked out. */
const NEAR_ZOOM = 8.5;
/** At most this far from the middle of the view (degrees of latitude; a leaning view reaches much further), and this much past the screen. */
const REACH = 0.7, MARGIN = 0.15;
/** The near box fades into the forecast's own snow over this share of its side. */
const FADE = 0.1;
/** The slope at the pin is read across this distance (m), as far as a slope that sun and wind treat as one. */
const ACROSS_M = 150;
const SETTLE_MS = 250;

interface Cells { bbox: Box; nx: number; ny: number; depth: Float32Array; change: Float32Array }

/** A value of a grid at a place, blended between its squares; NaN outside. */
function sample(f: Cells, of: Float32Array, lon: number, lat: number): number {
  const x = ((lon - f.bbox[0]) / (f.bbox[2] - f.bbox[0])) * f.nx - 0.5, y = ((lat - f.bbox[1]) / (f.bbox[3] - f.bbox[1])) * f.ny - 0.5;
  if (x < -0.5 || y < -0.5 || x > f.nx - 0.5 || y > f.ny - 0.5) return NaN;
  const i = Math.floor(x), j = Math.floor(y);
  let sum = 0, weight = 0;
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const v = of[Math.min(f.ny - 1, Math.max(0, j + b)) * f.nx + Math.min(f.nx - 1, Math.max(0, i + a))]!;
    const w = (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j);
    if (w > 0 && Number.isFinite(v)) { sum += w * v; weight += w; }
  }
  return weight ? sum / weight : NaN;
}

/** A part of a grid as a grid of its own, so what is drawn beside another picture ends exactly at its edge. */
function part(f: Cells, bbox: Box, spacing: number): Cells | null {
  if (bbox[2] - bbox[0] < 1e-6 || bbox[3] - bbox[1] < 1e-6) return null;
  const nx = Math.max(1, Math.ceil((bbox[2] - bbox[0]) / spacing)), ny = Math.max(1, Math.ceil((bbox[3] - bbox[1]) / spacing));
  const out: Cells = { bbox, nx, ny, depth: new Float32Array(nx * ny), change: new Float32Array(nx * ny) };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const lon = bbox[0] + ((i + 0.5) / nx) * (bbox[2] - bbox[0]), lat = bbox[1] + ((j + 0.5) / ny) * (bbox[3] - bbox[1]);
    out.depth[j * nx + i] = sample(f, f.depth, lon, lat);
    out.change[j * nx + i] = sample(f, f.change, lon, lat);
  }
  return out;
}

export function setupSnow(map: MapLibreMap, opts: SnowOptions) {
  const shown = (): 'depth' | 'change' => (opts.settings().shown === 'change' ? 'change' : 'depth');
  const fill = new TypedRateLayer('snow-grid', snowRenderStyle(shown()));
  // The scale on the card is drawn before the map's first colours.
  setSnowState({ shown: shown() });
  let active = false, cursor: Date | null = null;
  const online = () => navigator.onLine && !savedOnlyActive();

  // ---- the pin
  let pinKey = '';
  async function loadPin() {
    const p = opts.pin();
    if (!p) return;
    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    if (key === pinKey) return;
    pinKey = key;
    setSnowState({ pin: { lat: p.lat, lon: p.lon }, field: null, at: null, source: null, stations: 0, slope: null, ground: null, problem: online() ? null : 'Snow needs a connection' });
    opts.onData();
    if (!online()) { pinKey = ''; return; }
    const dLat = ACROSS_M / 111_320, dLon = dLat / Math.cos((p.lat * Math.PI) / 180);
    const slope = Promise.all([elevationAt(p.lon + dLon, p.lat), elevationAt(p.lon - dLon, p.lat), elevationAt(p.lon, p.lat + dLat), elevationAt(p.lon, p.lat - dLat)])
      .then(([e, w, n, s]): Slope => ({ east: (e! - w!) / (2 * ACROSS_M), north: (n! - s!) / (2 * ACROSS_M) })).catch(() => FLAT);
    try {
      const [start, lean, ground] = await Promise.all([snowStart([p.lon, p.lat, p.lon, p.lat]), slope, opts.ground(p.lon, p.lat).catch(() => null)]);
      if (key !== pinKey) return;
      const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
      const stations = start.field.stations.filter((s) => Math.hypot((s.lat - p.lat) * 111.32, (s.lon - p.lon) * kx) <= STATION_KM).length;
      setSnowState({ field: start.field, at: start.at, source: start.source, stations, slope: lean, ground, problem: null });
    } catch (err) {
      if (key !== pinKey) return;
      pinKey = '';
      console.warn('no snow on the ground at the pin', err);
      setSnowState({ problem: `No word on the snow on the ground (${failureReason(err)})` });
    }
    document.body.dataset.snowPin = snowState().field ? 'ready' : 'none';
    opts.onData();
  }

  // ---- the map
  let near: { key: string; map: SnowMap } | null = null;
  let nearAsked = '';
  let pinSeries: PinData['series'];
  /** The forecast's own snow over the screen: two pieces where it crosses the 180° line. */
  let wide: { req: GridRequest; span: SnowSpan }[] = [];
  let drawn: Cells[] = [];
  let seq = 0, timer = 0;

  /** The cornices along the ridges: on the snow the map shows, by the wind of the last month. */
  const cornices = setupCornices(map, {
    weather: opts.weather,
    pin: () => { const s = opts.pinData().series; return s ? { series: s, ground: snowState().ground ?? opts.pin()?.elevation ?? 0 } : null; },
    depth: (lng, lat) => { const f = drawn.at(-1); return f && near && map.getZoom() >= NEAR_ZOOM ? sample(f, f.depth, lng, lat) : NaN; },
    changed: opts.tagsChanged,
  });

  /** The bar holding the cursor, as the card counts it. */
  function bar(t: Date): [number, number] { return barHolding(t.getTime(), dayStart(t).getTime(), opts.barHours()); }

  function screen(): Box {
    const b = onScreen(map);
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }
  /** The box the near snow is worked out for: the screen and a little more, never far from its middle. */
  function nearBox(): Box {
    const [w, s, e, n] = screen(), c = map.getCenter(), wide = REACH / Math.max(0.3, Math.cos((c.lat * Math.PI) / 180));
    const mx = (e - w) * MARGIN, my = (n - s) * MARGIN;
    return [Math.max(w - mx, c.lng - wide), Math.max(s - my, c.lat - REACH), Math.min(e + mx, c.lng + wide), Math.min(n + my, c.lat + REACH)];
  }
  const holds = (m: SnowMap, b: Box) => m.bbox[0] <= b[0] + 1e-9 && m.bbox[1] <= b[1] + 1e-9 && m.bbox[2] >= b[2] - 1e-9 && m.bbox[3] >= b[3] - 1e-9;
  /** What the near snow must cover: the screen itself, within reach. */
  function wanted(): Box {
    const [w, s, e, n] = screen(), b = nearBox();
    return [Math.max(w, b[0]), Math.max(s, b[1]), Math.min(e, b[2]), Math.min(n, b[3])];
  }

  function draw() {
    if (!active || !cursor) return;
    const [from, to] = bar(cursor), mode = shown();
    const out: Cells[] = [], keys: string[] = [];
    const pieces = wide.map(({ req, span }) => {
      const [w, s, e, n] = req.bbox;
      return { key: req.key, spacing: req.spacing, bbox: [w + req.shift, s, e + req.shift, n] as Box, nx: req.nx, ny: req.ny, depth: span.depths.map((v) => v * 100), change: span.change.map((v) => v * 100) };
    });
    const usesNear = near && map.getZoom() >= NEAR_ZOOM ? near : null;
    if (usesNear) {
      const m = usesNear.map, around = pieces.find((p) => p.bbox[0] <= m.bbox[0] && p.bbox[2] >= m.bbox[2]) ?? pieces[0];
      const f: Cells = { bbox: [...m.bbox] as Box, nx: m.nx, ny: m.ny, ...mapSlice(m, cursor.getTime(), from, to) };
      if (around) {
        // Towards its edge the near snow turns into the forecast's own around it.
        for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
          const x = (i + 0.5) / f.nx, y = (j + 0.5) / f.ny, w = Math.min(1, Math.min(x, 1 - x, y, 1 - y) / FADE), k = j * f.nx + i;
          if (w >= 1 || !Number.isFinite(f.depth[k]!)) continue;
          const lon = f.bbox[0] + x * (f.bbox[2] - f.bbox[0]), lat = f.bbox[1] + y * (f.bbox[3] - f.bbox[1]);
          const d = sample(around, around.depth, lon, lat), c = sample(around, around.change, lon, lat);
          if (Number.isFinite(d)) f.depth[k] = d + w * (f.depth[k]! - d);
          if (Number.isFinite(c)) f.change[k] = c + w * (f.change[k]! - c);
        }
        const [w, s, e, n] = around.bbox, [a, b, c, d] = f.bbox;
        const parts: Box[] = [[w, s, e, Math.min(n, b)], [w, Math.max(s, d), e, n], [w, Math.max(s, b), Math.min(e, a), Math.min(n, d)], [Math.max(w, c), Math.max(s, b), e, Math.min(n, d)]];
        parts.forEach((q, k) => { const p = part(around, q, around.spacing); if (p) { out.push(p); keys.push(`${around.key}|${usesNear.key}|${k}`); } });
      }
      out.push(f); keys.push(usesNear.key);
    } else for (const p of pieces) { out.push(p); keys.push(p.key); }
    drawn = out;
    fill.setFields(out.map((f, k) => snowDrawField(f, mode, keys[k]!)));
    document.body.dataset.snowMap = !out.length ? 'none' : usesNear ? 'near' : 'wide';
    cornices.again(cursor);
    opts.onDrawn();
  }

  async function loadNear() {
    if (map.getZoom() < NEAR_ZOOM) return;
    const weather = opts.weather(), pin = opts.pin(), data = opts.pinData(), st = snowState();
    const fits = near && holds(near.map, wanted()) && near.map.bbox[3] - near.map.bbox[1] < 2.5 * (nearBox()[3] - nearBox()[1]);
    const about = `${weather?.model}|${weather?.run.toISOString()}|${data.series ? 'pin' : ''}`;
    if (fits && near!.key.endsWith(about)) return;
    const box = nearBox(), key = `${box.map((v) => v.toFixed(3)).join(',')}|${about}`;
    if (key === nearAsked) return;
    nearAsked = key;
    try {
      const got = await mapSnow(box, map.getZoom(), weather, data.series && pin ? { series: data.series, sky: data.sky, ground: st.ground ?? pin.elevation ?? 0 } : null);
      if (key !== nearAsked) return;
      if (got) { near = { key, map: got.map }; document.body.dataset.snowWeather = got.pinOnly ? 'pin' : 'around'; draw(); }
    } catch (err) {
      console.warn('no snow worked out for the map', err);
    } finally {
      if (key === nearAsked) nearAsked = '';
    }
  }

  async function loadWide(t: Date) {
    const [from, to] = bar(t), box = screen();
    const reqs = gridRequests(box, Math.min(map.getZoom(), NEAR_ZOOM));
    const mine = ++seq, spans = await Promise.all(reqs.map((req) => snowSpan(t, new Date(from), new Date(to), req)));
    if (mine !== seq || !active) return;
    const got = reqs.flatMap((req, k) => (spans[k] ? [{ req, span: spans[k] }] : []));
    if (got.length) wide = got;
    draw();
  }

  /** Waits until the time rests, then reads; settles once the snow is drawn, or a newer time takes over. */
  let loaded = () => {};
  function load(t: Date): Promise<void> {
    clearTimeout(timer);
    loaded();
    return new Promise<void>((done) => {
      loaded = done;
      timer = window.setTimeout(() => { if (!active) { done(); return; } if (!online()) { draw(); done(); return; } void Promise.allSettled([loadNear(), loadWide(t)]).then(() => done()); }, SETTLE_MS);
    });
  }

  /** Called with every fill update: the layer is on screen (or not), at this cursor time. Settles once that time is drawn. */
  async function update(isActive: boolean, t: Date | null, moving = false): Promise<void> {
    const was = active;
    active = isActive;
    cursor = t;
    if (!active || !moving) cornices.update(active, t);
    if (!active) {
      if (was) { clearTimeout(timer); loaded(); ++seq; fill.setFields([]); drawn = []; near = null; wide = []; nearAsked = ''; }
      return;
    }
    setSnowState({ cursor: t, shown: shown(), barHours: opts.barHours() });
    if (!was) fill.setStyle(snowRenderStyle(shown()));
    if (!moving) void loadPin();
    if (!t) return;
    draw();
    if (!moving) await load(t);
  }

  return {
    cornices,
    addLayers(before?: string) { map.addLayer(fill, before); },
    update,
    /** The time line's cursor moved, or the card's bar size changed (the readout reads both). */
    setCursor(t: Date | null) {
      cursor = t;
      setSnowState({ cursor: t, shown: shown(), barHours: opts.barHours() });
      // The pin's weather arrived: it stands for the map where the service gave none around it.
      const series = opts.pinData().series;
      if (series === pinSeries) return;
      pinSeries = series;
      if (active && t && series && !near) void load(t);
    },
    pinMoved() { if (active) void loadPin(); },
    /** The Summary shows the pin's depth. */
    forSummary: () => loadPin(),
    /** A setting changed: the map switches between depth and change. */
    changed() { setSnowState({ shown: shown() }); fill.setStyle(snowRenderStyle(shown())); draw(); },
    /** The snow on the map at a place standing `height` metres high (cm), or null where the map has none. */
    at(lng: number, lat: number, height: number): PlaceValue | null {
      const f = drawn.findLast((x) => lng >= x.bbox[0] && lng <= x.bbox[2] && lat >= x.bbox[1] && lat <= x.bbox[3]);
      if (!f) return null;
      const depth = sample(f, f.depth, lng, lat), change = sample(f, f.change, lng, lat);
      if (!Number.isFinite(depth)) return null;
      const st = snowState().field;
      // A summit stands above its square: deeper by as much as the start is there.
      const here = st && depthAt(st, lng, lat, height), square = st && near && f === drawn.at(-1) ? depthAt(st, lng, lat, sampleHeight(near.map, lng, lat)) : null;
      const more = here && square && square > 0.1 ? Math.min(1.5, Math.max(1, here / square)) : 1;
      return { value: depth * more, second: Number.isFinite(change) ? change : undefined };
    },
  };
}

function sampleHeight(m: SnowMap, lon: number, lat: number): number {
  const i = Math.min(m.nx - 1, Math.max(0, Math.floor(((lon - m.bbox[0]) / (m.bbox[2] - m.bbox[0])) * m.nx)));
  const j = Math.min(m.ny - 1, Math.max(0, Math.floor(((lat - m.bbox[1]) / (m.bbox[3] - m.bbox[1])) * m.ny)));
  return m.heights[j * m.nx + i]!;
}
