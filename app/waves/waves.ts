// The Waves layer's wiring: the wave forecasts and the wind over lakes, for
// the pin and for the map; the colours, the moving crests seen from a
// distance, and the sea in 3D close in. It hands what it holds to the layer
// through core/waves/state; the layer never sees a provider. Online only.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import type { BBox } from '../../core/geo/grid-request';
import { latOf, lonOf, mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import { metresPerUnitAt } from '../../render/globe';
import type { SeaTint } from '../../render/effects/sea-layer';
import { waveRgb } from '../../core/waves/colours';
import { ageText, runAgeHours } from '../../core/time/run-age';
import { showRipples } from '../map/water';
import { crestsOver, levelsAt } from '../../core/waves/crests';
import { compose, greatLakes, measure, modelShare, read, squareAt, type Filled, type Openings, type Sample, type WavePicture } from '../../core/waves/field';
import { HOURS_BACK } from '../../core/waves/growth';
import { swellHeight } from '../../core/waves/sea';
import { setWaveState, waveState } from '../../core/waves/state';
import { wavesDrawField, wavesRenderStyle } from '../../layers/waves';
import { RestingClock } from '../../render/effects/frame-timer';
import { WaveCrestsLayer } from '../../render/effects/wave-crests-layer';
import { TypedRateLayer, type ShapeField } from '../../render/grid-gl/typed-rate-layer';
import { savedOnlyActive } from '../data/connection';
import { weatherCover } from '../map/map-layer';
import { onScreen } from '../map/on-screen';
import { fewAtATime } from '../tide/kept';
import { openWaters, waterAtPlace, waterShapes, wetIn } from '../tide/water-shape';
import { setupClose, type SeaHere } from './close';
import { lakesRound } from './lakes';
import { loadPin } from './pin';
import * as src from './sources';
import { H, STEP, type Ask, type Part } from './sources';

export interface WavesOptions {
  settings(): Record<string, string | boolean>;
  pin(): { lat: number; lon: number } | null;
  /** The weather models' runs that reach a place, best first: their wind makes the waves on lakes. */
  windRuns(lat: number, lon: number): RunMetadata[];
  /** New values at the pin: the readout, chart and details redraw. */
  onData(): void;
  /** The hours the time line has changed. */
  onSteps(): void;
}

/** How far back and ahead the time line goes when no run says. */
const BACK = 12 * H, AHEAD = 9 * 24 * H;
/** Below this zoom the global forecast is drawn; from here the finer ones. */
const FINE_FROM = 5;
/** Below this the whole earth's squares are fine enough. */
const WHOLE_TO = 3.2;
/** Lakes and inlets are worked out from this zoom. */
const LAKES_FROM = 7.3;
/** Squares along the longer side of the picture. */
const SQUARES = 200;
/** Steps read ahead once the map rests, so that Play follows at once. */
const READ_AHEAD = 8;
/** The smallest side of the picture's box, before its margins (degrees). */
const LEAST_BOX = 0.2;
/** Places looked at along each side of the screen for water. */
const LOOKS = 40;
/** Places the 3D sea's colours are taken at along each side, and how far from the middle (points). */
const TINTS = 40, TINT_REACH = 1500;
const SETTLE_MS = 250, SHAPE_MS = 80, MOVING_MS = 250, PIN_AGAIN_MS = 60_000;
/** The pin's own waves are the ones drawn in 3D this near to it (km). */
const PIN_NEAR_KM = 12;
/** Older than this a run is behind. */
const STALE = 15 * H, STALE_GLOBAL = 36 * H;
/** Work on the open water stops after this long to let the map draw (ms). */
const SLICE_MS = 7;

const breathe = () => new Promise<void>((r) => { setTimeout(r, 0); });

/**
 * What shows the waves' movement without the Waves layer: Tides, on its own colours (where its water is, and what colour
 * it has there), or the map's own look (`calm`: they lie on the water as it is, and rest with the map).
 */
export interface WavesHost { wet?(x: number, y: number): boolean | null; colourAt(lon: number, lat: number): readonly number[] | null; calm?: boolean; /** How far light and shade give way to the colours, 0 to 1. */ soft?(): number }

/** The waves of the map's own look are there from this zoom: further out they would be a pattern, not waves. */
const LOOK_FROM = 8, LOOK_FADE = 0.4;
/** How strongly their crests show. */
const LOOK_SHOW = 0.7;
/** How far light and shade give way: to a layer's colours, so that they can still be read, and on the map's own water. */
const SOFT = 0.6, SOFT_LOOK = 0.25;
/** Any blue will do: the look draws light and shade alone, measured against it. */
const LOOK_BLUE = [62, 118, 168] as const;

export function setupWaves(map: MapLibreMap, opts: WavesOptions) {
  /** Set while another layer shows the movement alone: no colours, no pin, and nothing waits for it. */
  let host: WavesHost | null = null;
  const part = (): Part => (!host && opts.settings().shown === 'swell' ? 'swell' : 'all');
  const fill = new TypedRateLayer('waves-grid', wavesRenderStyle());
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, crests = new WaveCrestsLayer(still), close = setupClose(map, still);
  (window as unknown as { tempestWaves: unknown }).tempestWaves = { crests, sea: close.layer };
  setWaveState({ shown: part() });
  let active = false, cursor: Date | null = null;
  /** The map's own look (Kaden, Dec 27 2026: waves on the water "might be a nice default layer. Like having snow on the landscape"). */
  const look: WavesHost = { colourAt: () => LOOK_BLUE, calm: true, soft: () => (weatherCover() > 0 ? SOFT : SOFT_LOOK) }, clock = new RestingClock();
  const calm = () => host?.calm === true, tooFar = () => calm() && map.getZoom() < LOOK_FROM;
  const online = () => navigator.onLine && !savedOnlyActive();
  const stepOf = (t: Date) => Math.round(t.getTime() / STEP) * STEP;

  // ---- the time line
  function steps(): Date[] {
    const files = src.heldFiles(), now = Date.now(), from = Math.max(Math.floor((now - BACK) / STEP) * STEP, files?.validTimes[0]?.getTime() ?? 0);
    const to = files?.validTimes.at(-1)?.getTime() ?? src.heldCoastal()?.to.getTime() ?? Math.floor((now + AHEAD) / STEP) * STEP;
    return Array.from({ length: Math.max(1, Math.round((to - from) / STEP) + 1) }, (_, k) => new Date(from + k * STEP));
  }

  let line = '';
  /** Tells the time line only when its hours are others: it redraws the fills, which come back here. */
  function tellSteps() { const l = steps(), k = `${l[0]!.getTime()}|${l.length}`; if (k !== line) { line = k; opts.onSteps(); } }

  // ---- the pin
  let pinSeq = 0, pinAt = 0, pinKey = '', told = () => {};
  /** The pin's first hours are in, or it has none. */
  let pinFirst: Promise<void> = Promise.resolve();
  async function readPin(): Promise<void> {
    const p = opts.pin();
    if (!p) return;
    const mine = ++pinSeq, key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    pinAt = Date.now();
    if (key !== pinKey) { pinKey = key; setWaveState({ water: null, hours: [], places: [], open: null, winds: new Map(), problem: null }); opts.onData(); }
    delete document.body.dataset.wavesPin;
    if (!online()) { if (!waveState().hours.length) setWaveState({ problem: 'The waves need a connection' }); done(); return; }
    await src.filesRun();
    if (mine !== pinSeq) return;
    tellSteps();
    await loadPin({ ...p, times: steps().map((t) => t.getTime()), runs: opts.windRuns(p.lat, p.lon), current: () => mine === pinSeq, changed: () => { if (waveState().hours.length) { told(); document.body.dataset.wavesPin = waveState().water ?? 'none'; } opts.onData(); } });
    if (mine === pinSeq) done();
  }
  function done() { document.body.dataset.wavesPin = waveState().water ?? 'none'; told(); opts.onData(); }
  const loadPinSafely = () => { pinFirst = new Promise((r) => { told = r; }); readPin().catch((err) => { console.warn('waves at the pin unavailable', err); setWaveState({ problem: 'The wave forecast did not answer' }); done(); }); };

  // ---- the map
  let timer = 0, shapeTimer = 0, seq = 0;
  const flat = (): BBox => { const b = onScreen(map); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; };
  /** The box of the picture for a view: wider than the screen, on a steady lattice so that small moves reuse it. */
  function boxOf([w, s, e, n]: BBox): BBox {
    if (map.getZoom() < WHOLE_TO || e - w >= 200) return src.WHOLE;
    // Close in, the squares round the view: the models' own are kilometres wide.
    const size = Math.max(e - w, n - s, LEAST_BOX), snap = 2 ** Math.round(Math.log2(size / 3));
    return [Math.floor((w - size * 0.25) / snap) * snap, Math.max(-80, Math.floor((s - size * 0.25) / snap) * snap), Math.ceil((e + size * 0.25) / snap) * snap, Math.min(84, Math.ceil((n + size * 0.25) / snap) * snap)];
  }
  /** The grids a box needs at a step, finest first. */
  function wanted(box: BBox, t: number): Ask[] {
    const p = part(), whole = box === src.WHOLE;
    if (whole || map.getZoom() < FINE_FROM) return whole ? [src.wholeAsk(p, globalStep(t))] : src.asks('global', p, box, globalStep(t));
    const out: Ask[] = [], coast = src.covers(src.heldCoastal(), t) ? src.asks('coastal', p, box, t) : [];
    out.push(...coast);
    if (src.hasStep(src.heldFiles(), t) && !(coast.length && inPacific(box))) out.push(...src.asks('files', p, box, t));
    return out;
  }
  /** Off BC the coastal model holds all the sea there is. */
  const inPacific = (b: BBox) => b[0] > -150 && b[1] > 47.2 && b[2] < -116 && b[3] < 60.5;
  /** Before the global run starts, its first step stands. */
  const globalStep = (t: number) => { const r = src.heldGlobal(); return r ? Math.min(r.to.getTime(), Math.max(r.from.getTime(), t)) : t; };

  let openings: { key: string; box: BBox; got: Openings } | null = null;
  const sizeOf = (b: BBox) => { if (b === src.WHOLE) return { nx: 360, ny: 164 }; const wide = (b[2] - b[0]) * Math.max(0.2, Math.cos((((b[1] + b[3]) / 2) * Math.PI) / 180)), tall = b[3] - b[1], k = SQUARES / Math.max(wide, tall); return { nx: Math.max(2, Math.round(wide * k)), ny: Math.max(2, Math.round(tall * k)) }; };
  const middle = (b: BBox) => [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2] as const;
  /**
   * The wind that made a step's waves, read at the step itself and the three
   * before it: each stands for the hours round it. The hours between would cost
   * three times the reading (Dec 26); the pin does the same.
   */
  // The map's look takes the wind of the hour itself for all of them: a picture of the water, not a reading.
  const back = (t: number) => calm() ? [t] : Array.from({ length: Math.round((HOURS_BACK - 1) / 3) + 1 }, (_, k) => t - k * STEP);

  let picture: { key: string; hour: string; got: WavePicture } | null = null, shapes: readonly (ShapeField | null)[] = [], drawnAt = 0;
  /** What is held for the view now, put together and drawn; the last picture stands while nothing is. */
  function draw() {
    if (!active || !cursor) return;
    if (tooFar() || !anyWater()) { away(); return; }
    const t = stepOf(cursor), box = boxOf(flat()), { nx, ny } = sizeOf(box), zoom = map.getZoom(), asked = wanted(box, t);
    const held = asked.map(src.heldGrid), missing = held.some((g) => !g) || !asked.length;
    // What is on its way is stood in for by the same forecast over the boxes seen before, then by the whole earth's.
    const models = asked.flatMap((a, i) => { const g = held[i]; return g ? [g] : src.heldNear(a).map((n) => ({ ...n, standIn: true })); }), near = models.filter((g) => g.standIn).map((g) => g.bbox.join()).join(';');
    const world = missing ? src.heldGrid(src.wholeAsk(part(), globalStep(t))) : null;
    if (world) models.push(world);
    const runs = opts.windRuns(...middle(box)), open = openings && openings.key.startsWith(box.join(',')) ? openings : null;
    const grids = open ? back(t).map((h) => src.heldWind(runs, box, zoom, h)) : [], hourly = Array.from({ length: HOURS_BACK }, (_, k) => grids[calm() ? 0 : Math.round(k / 3)] ?? null);
    const windy = open && grids[0] ? { openings: open.got, winds: (lon: number, lat: number) => hourly.map((g) => src.windOf(g, lon, lat)) } : null;
    if (!models.length && !windy) { if (!picture) { fill.setFields([]); document.body.dataset.wavesMap = 'none'; } stand(); return; }
    const key = `${box.join(',')}|${t}|${part()}|${asked.map((a, i) => (src.heldGrid(a) ? i : '-')).join('')}|${near}|${world ? 'w' : ''}|${open?.key}|${grids.filter(Boolean).length}`;
    if (picture?.key !== key) {
      // A new box: the wind's waves on lakes and inlets take a moment to work out, and the last picture's stand in until then.
      const hour = `${t}|${part()}`;
      picture = { key, hour, got: compose(box, nx, ny, models, windy, picture?.hour === hour ? picture.got : null) };
      if (!host) fill.setFields([wavesDrawField(picture.got, box.join(','))]);
    }
    document.body.dataset.wavesMap = missing ? 'coarse' : 'forecast';
    stand();
  }

  const got: Sample = { h: 0, t: 0, e: 0, n: 0, km: 0 };
  /** The picture's waves at a place; null where there are none. */
  function wavesAt(lon: number, lat: number): Sample | null {
    const p = picture?.got;
    if (!p) return null;
    const k = squareAt(p, lon, lat);
    if (k < 0 || !p.cover[k] || !Number.isFinite(p.h[k]!)) return null;
    got.h = p.h[k]!; got.t = p.t[k]!; got.e = p.e[k]!; got.n = p.n[k]!;
    return got;
  }
  /** Whether the map shows open water at a place (Web Mercator). */
  const isWater = (x: number, y: number) => (host?.wet ? host.wet(x, y) : wetIn(shapes, x, y)) ?? false;
  /** Whether the look has any water on screen to draw on: dry country asks for no forecast. */
  function anyWater(): boolean {
    if (!calm()) return true;
    const [w, s, e, n] = flat(), x = mercX(w), y = mercY(Math.min(84, n)), dx = (mercX(e) - x) / LOOKS, dy = (mercY(Math.max(-80, s)) - y) / LOOKS;
    for (let j = 0; j <= LOOKS; j++) for (let i = 0; i <= LOOKS; i++) if (isWater(x + i * dx, y + j * dy)) return true;
    return false;
  }
  /** No waves for this view. */
  function away() { crests.setVisible(false); here3d = null; close.update(null); drawnAt = performance.now(); }
  let here3d: SeaHere | null = null;
  crests.setShow(() => (here3d ? 1 - close.share() * close.layer.there : 1) * (calm() ? LOOK_SHOW * Math.min(1, Math.max(0, (map.getZoom() - LOOK_FROM) / LOOK_FADE)) : 1));
  /** The 3D sea and the crests seen from a distance give way to each other as the map comes closer. */
  function lean() { close.update(active ? here3d : null); }
  /** The colours of the water round the middle, for the 3D sea: the host's, or the waves' heights'. */
  function tintHere(): SeaTint | undefined {
    if (calm() || !picture) return undefined;
    const c = map.getCenter(), x = mercX(c.lng), y = mercY(c.lat), half = ((TINT_REACH * metresPerPoint(map.getZoom(), c.lat)) / metresPerUnitAt(c.lat)), data = new Uint8Array(TINTS * TINTS * 4);
    for (let j = 0; j < TINTS; j++) for (let i = 0; i < TINTS; i++) {
      const lon = lonOf(x + (((i + 0.5) / TINTS) * 2 - 1) * half), lat = latOf(y + (((j + 0.5) / TINTS) * 2 - 1) * half), s = host ? null : wavesAt(lon, lat), rgb = host ? host.colourAt(lon, lat) : s && waveRgb(s.h);
      if (rgb) data.set([rgb[0]!, rgb[1]!, rgb[2]!, 255], (j * TINTS + i) * 4);
    }
    return { x, y, half, size: TINTS, data };
  }
  /** The sea at the middle of the map: the pin's own waves when it stands near, else the map's. */
  function seaHere(): SeaHere | null { const s = seaAt(); return s && { ...s, tint: tintHere() }; }
  function seaAt(): SeaHere | null {
    const c = map.getCenter(), t = cursor ? stepOf(cursor) : 0, st = waveState(), p = opts.pin(), swell = part() === 'swell';
    const runs = opts.windRuns(...middle(boxOf(flat()))), w = src.windOf(src.heldWind(runs, boxOf(flat()), map.getZoom(), t), c.lng, c.lat) ?? st.winds.get(t), wind = w ? Math.hypot(w.u, w.v) : 0;
    const near = p && Math.hypot(p.lat - c.lat, (p.lon - c.lng) * Math.cos((c.lat * Math.PI) / 180)) * 111.2 < PIN_NEAR_KM ? st.hours.find((h) => h.time === t) : undefined;
    if (near && !host) { const trains = near.trains.filter((x) => !swell || x.kind !== 'wind'); if (trains.length) return { h: swell ? swellHeight(near) : near.h, trains, wind }; }
    // The nearest water to the middle: the middle itself may lie on the shore.
    const e = map.getBounds(), dx = (e.getEast() - e.getWest()) / 16, dy = (e.getNorth() - e.getSouth()) / 16;
    for (let r = 0; r <= 8; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i += Math.abs(j) === r ? 1 : Math.max(1, 2 * r)) {
      const lon = c.lng + i * dx, lat = c.lat + j * dy;
      if (host && !isWater(mercX(lon), mercY(lat))) continue;
      const s = wavesAt(lon, lat), colour = s && host ? host.colourAt(lon, lat) : undefined;
      if (s && s.h > 0 && colour !== null) return { h: s.h, trains: [{ h: s.h, t: s.t, from: (Math.atan2(-s.e, -s.n) * 180) / Math.PI }], wind, colour, soft: host ? host.soft?.() ?? SOFT : 0, glass: calm() };
    }
    return null;
  }
  /** The lattices of the crests on the map now. */
  let stood = '';
  /** The crests over the view, on the water as the map has it. */
  function stand() {
    if (close.share() === 1 && close.layer.there === 1 && (here3d = seaHere())) { lean(); drawnAt = performance.now(); return; }
    const [w, s, e, n] = flat(), raised = !!map.getTerrain();
    stood = levelsAt(map.getZoom()).join();
    const list = crestsOver([mercX(w), mercY(Math.min(84, n)), mercX(e), mercY(Math.max(-80, s))], map.getZoom(), (x, y) => (isWater(x, y) ? wavesAt(lonOf(x), latOf(y)) : null), isWater);
    crests.set(list, (c) => (raised ? map.queryTerrainElevation([lonOf(c.x), latOf(c.y)]) ?? 0 : 0));
    crests.setVisible(active && list.length > 0);
    here3d = close.share() > 0 ? seaHere() : null;
    lean();
    drawnAt = performance.now();
  }

  /** The shores round the view and the open water for every square the wind's waves may count at. */
  async function loadLakes(box: BBox, t: number, here: () => boolean): Promise<void> {
    if (map.getZoom() < LAKES_FROM || box === src.WHOLE) return;
    const zoom = map.getZoom(), runs = opts.windRuns(...middle(box));
    if (!runs.length) return;
    // The pin's own hours come first.
    await Promise.race([pinFirst, new Promise((r) => { setTimeout(r, 6000); })]);
    if (!here()) return;
    const wind = fewAtATime(back(t), 4, async (h) => { if (here()) await src.windGrid(runs, box, zoom, h); });
    const round = await lakesRound(box);
    if (!round || !here()) return;
    const models = wanted(box, t).map(src.heldGrid).filter((g): g is Filled => g !== null), { nx, ny } = sizeOf(box), key = `${box.join(',')}|${models.map((m) => m.km.toFixed(1)).join()}`;
    if (openings?.key !== key) {
      const one: Sample = { ...got }, work = measure(round, box, nx, ny, (lon, lat, fresh) => {
        if (fresh && !greatLakes(lon, lat)) return true;
        for (const m of models) { if (read(m, lon, lat, one)) return modelShare(one.km, m.km) < 1; if (m.alone?.some(([w, s, e, n]) => lon > w && lon < e && lat > s && lat < n)) return true; }
        return true;
      });
      for (let until = performance.now() + SLICE_MS; ;) {
        const step = work.next();
        if (step.done) { openings = { key, box, got: step.value }; break; }
        if (performance.now() < until) continue;
        await breathe();
        if (!here()) return;
        until = performance.now() + SLICE_MS;
      }
    }
    await wind;
    if (here()) draw();
  }

  let loading = '', loadedAt = 0;
  /** The step being read is drawn. */
  let stepDrawn: Promise<void> = Promise.resolve();
  /** The step looked at first, then the steps after it, for as long as the map and the layer stay. */
  async function load(t0: Date, again = false): Promise<void> {
    if (calm()) void lookShape();
    // The same view and step, on its way or done: nothing to ask.
    const want = [...boxOf(flat()), map.getZoom().toFixed(1), stepOf(t0), part(), online(), opts.windRuns(...middle(boxOf(flat()))).length > 0].join(' ');
    if (!again && want === loading && performance.now() - loadedAt < PIN_AGAIN_MS) return stepDrawn;
    loading = want;
    loadedAt = performance.now();
    const read = new Promise<void>((drawn, failed) => { readStep(t0, drawn).then(drawn, failed); });
    stepDrawn = read.catch(() => undefined);
    return read;
  }
  /** Reads a step and draws it (`drawn`), then reads the steps after it. */
  async function readStep(t0: Date, drawn: () => void) {
    const mine = ++seq, t = stepOf(t0), here = () => mine === seq && active;
    delete document.body.dataset.wavesAhead;
    if (calm()) { await lookShape(); if (here()) draw(); if (!here() || tooFar() || !anyWater()) { drawn(); return; } }
    if (!online()) { draw(); return; }
    const far = map.getZoom() < FINE_FROM;
    await Promise.all(far ? [src.globalRun(), src.filesRun()] : [src.coastalRun(), src.filesRun()]);
    if (!here()) return;
    tellSteps();
    const box = boxOf(flat()), read1 = async (h: number) => { if (here()) await Promise.all(wanted(box, h).map(src.grid)); };
    const wave = read1(t), world = (calm() ? Promise.resolve(null) : src.globalRun()).then(() => (here() && !calm() ? src.grid(src.wholeAsk(part(), globalStep(t))) : null)).then(() => { if (here()) draw(); });
    await wave;
    if (!here()) return;
    draw();
    opts.onData();
    await Promise.all([world, loadLakes(box, t, here)]);
    if (!here()) return;
    // The country round about, in wider squares: a pinch out finds its waves there.
    if (!far && !calm()) { const [w, s, e, n] = box, x = e - w, y = n - s; void Promise.all(wanted([w - x, Math.max(-80, s - y), e + x, Math.min(84, n + y)], t).map((a) => src.grid(src.coarse(a)))); }
    // Close in, the wind draws the white caps.
    if (close.share() > 0) { await src.windGrid(opts.windRuns(...middle(box)), box, map.getZoom(), t); if (!here()) return; stand(); }
    document.body.dataset.wavesReady = String(t);
    drawn();
    // Another layer's Play reads its own hours ahead; the waves follow once it rests.
    if (host) return;
    const last = steps().at(-1)!.getTime(), ahead = Array.from({ length: READ_AHEAD }, (_, k) => t + (k + 1) * STEP).filter((h) => h <= last), runs = opts.windRuns(...middle(box)), zoom = map.getZoom();
    await fewAtATime(ahead, 2, async (h) => { await read1(h); if (openings && here()) await src.windGrid(runs, box, zoom, h); });
    if (here()) document.body.dataset.wavesAhead = 'ready';
  }

  /** Whether part of a view lies outside the picture that is drawn. */
  function leaves([w, s, e, n]: BBox): boolean {
    const p = picture?.got.bbox;
    if (!p || p[2] - p[0] >= 360) return false;
    const x = w - 360 * Math.floor((w - p[0]) / 360);
    return x + (e - w) > p[2] || Math.max(-80, s) < p[1] || Math.min(84, n) > p[3];
  }

  // ---- the water's shape
  const water = waterShapes((next) => { shapes = next; if (active) { if (!host) fill.setShapes(next); if (!tooFar()) stand(); } }, openWaters);
  function shape() { if (active && !host) void water.settled(flat(), map.getZoom()); }
  /** The same for the map's look, which waits for it: made again for another view only. */
  let shaped: { view: string; made: Promise<void> } | null = null;
  function lookShape(): Promise<void> {
    if (tooFar()) return Promise.resolve();
    const view = [...flat().map((v) => v.toFixed(5)), map.getZoom().toFixed(2)].join(' ');
    if (shaped?.view !== view) shaped = { view, made: water.settled(flat(), map.getZoom()) };
    return shaped.made;
  }
  function shapeSoon() { clearTimeout(shapeTimer); shapeTimer = window.setTimeout(shape, SHAPE_MS); }
  map.on('move', () => {
    if (!active) return;
    if (calm()) clock.wake();
    if (tooFar()) { if (here3d || crests.size) away(); return; }
    if (!host || calm()) water.moving(flat(), map.getZoom());
    if (here3d || close.share() > 0) lean();
    // A view that leaves the picture gets the next one in the same frame, or its edges would show no waves for a moment.
    if (performance.now() - drawnAt > MOVING_MS || leaves(flat()) || ((close.share() < 1 || close.layer.there < 1) && stood !== levelsAt(map.getZoom()).join())) draw();
  });
  map.on('moveend', () => { if (active) { draw(); shapeSoon(); } });

  let settled = () => {};
  /** Called with every fill update: the layer is on screen (or not), at this cursor time. Settles once that time is drawn. */
  async function update(isActive: boolean, t: Date | null, moving = false, on: WavesHost | null = null): Promise<void> {
    // From another layer's waves to its own, or back: all is put away first.
    if (isActive && active && on !== host) void update(false, null);
    if (isActive) { host = on; for (const l of [crests, close.layer]) l.setClock(calm() ? clock : null); }
    const was = active;
    active = isActive;
    cursor = t;
    if (was !== active) showRipples(map, !active);
    if (!active) {
      if (was) { shaped = null; clearTimeout(timer); settled(); clearTimeout(shapeTimer); ++seq; loading = ''; line = ''; picture = null; fill.setFields([]); fill.setShapes(null); crests.setVisible(false); here3d = null; close.update(null); close.forget(); }
      return;
    }
    if (host) pinFirst = Promise.resolve();
    else {
      setWaveState({ cursor: t, shown: part() });
      if (!was) { water.now(); shapeSoon(); loadPinSafely(); }
    }
    if (!t) return;
    draw();
    if (moving) return;
    clearTimeout(timer);
    settled();
    const loaded = new Promise<void>((done) => {
      settled = done;
      timer = window.setTimeout(() => {
        if (!active) { done(); return; }
        load(t).catch((err) => console.warn('waves on the map unavailable', err)).finally(done);
        // Newer runs, or what did not come the last time.
        if (!host && Date.now() - pinAt > PIN_AGAIN_MS) loadPinSafely();
      }, SETTLE_MS);
    });
    if (!host) await loaded;
  }

  // The signal came back, or went.
  for (const change of ['online', 'offline']) addEventListener(change, () => { if (!active) return; if (!host) { shapeSoon(); loadPinSafely(); } if (cursor) load(cursor, true).catch(console.error); });

  return {
    /** The waves as part of the map, for `update` under any layer that leaves the water alone. */
    look,
    /** The colours, under the shading of the ground. */
    addLayers(under?: string) { map.addLayer(fill, under); },
    /** The crests and the 3D sea, under the labels: over everything painted on the ground, or the ground is painted in one more texture. */
    addWaves(labels?: string) { map.addLayer(crests, labels); map.addLayer(close.layer, labels); },
    update,
    setCursor(t: Date | null) { cursor = t; setWaveState({ cursor: t, shown: part() }); },
    pinMoved() { if (active && !host) loadPinSafely(); },
    /** The Summary shows the pin's waves: asked for only where the pin is on water, and again only for another pin or after a while. */
    async forSummary(): Promise<void> {
      const p = opts.pin(), key = p ? `${p.lat.toFixed(4)},${p.lon.toFixed(4)}` : '';
      if (!p || (key === pinKey && Date.now() - pinAt <= PIN_AGAIN_MS)) return;
      const water = await waterAtPlace(p.lat, p.lon), now = opts.pin();
      if (now?.lat !== p.lat || now.lon !== p.lon) return;
      if (water && water !== 'land' && water !== 'river') { loadPinSafely(); return; }
      // The last pin's waves are not this one's.
      if (key !== pinKey && waveState().hours.length) { pinKey = ''; setWaveState({ water, hours: [], places: [] }); opts.onData(); }
    },
    /** All the waves or the swell alone was picked. */
    changed() {
      setWaveState({ shown: part() });
      draw();
      opts.onData();
      if (cursor) load(cursor, true).catch(console.error);
    },
    steps,
    /** What the line under the layer's name says: how old the pin's forecast is. */
    ageLine(now = new Date()): { text: string; stale: boolean } {
      const st = waveState(), own = st.water === 'lake' || st.water === 'inlet', run = own ? st.wind?.run ?? null : st.coastal ?? st.global;
      if (st.water === 'land') return { text: 'The pin is on land', stale: false };
      if (st.water === 'river') return { text: 'No waves on rivers', stale: false };
      if (run && st.hours.length) return { text: `${own ? 'Wind ' : ''}${ageText(runAgeHours(run, now))}${online() ? '' : ' · offline'}`, stale: now.getTime() - run.getTime() > (st.coastal || own ? STALE : STALE_GLOBAL) };
      if (!online()) return { text: 'Waves · needs a connection', stale: true };
      return st.problem ? { text: `${src.waveFailure() ? 'No word on the waves · tap to retry' : st.problem}`, stale: true } : { text: 'Finding the wave forecast…', stale: false };
    },
    /** The card's source button. */
    short(): string {
      const st = waveState();
      if (st.water === 'lake' || st.water === 'inlet') return 'From the wind';
      const t = (cursor ?? new Date()).getTime();
      return st.coastal && (st.coastalTo ?? 0) >= t ? 'RDWPS' : st.global ? 'MFWAM' : 'Waves';
    },
    /** What it is made of, for the source menu. */
    sourceRows(now = new Date()) {
      const age = (d: Date | null | undefined) => (d ? ageText(runAgeHours(d, now)) : 'not loaded'), st = waveState();
      return [
        { id: 'eccc-rdwps', label: 'ECCC RDWPS', detail: 'Canada’s coasts and the Great Lakes · 2.5 km · 2 days', age: age(src.heldCoastal()?.run) },
        { id: 'openmeteo-maps-waves', label: 'Météo-France MFWAM', detail: 'Every ocean · 8 km · 10 days', age: age(src.heldFiles()?.referenceTime) },
        { id: 'eccc-gdwps', label: 'ECCC GDWPS', detail: 'Every ocean, zoomed out · 25 km · 10 days', age: age(src.heldGlobal()?.run) },
        { id: 'wind', label: 'Worked out from the wind', detail: 'Other lakes and inlets · from the weather models', age: age(st.wind?.run) },
      ];
    },
    needsRetry: () => !!waveState().problem && src.waveFailure() !== null,
    retry() { loadPinSafely(); if (cursor) load(cursor, true).catch(console.error); },
  };
}
