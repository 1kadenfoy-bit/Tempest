// The Tides layer's wiring: the stations that come with the app, the sea's
// forecast, the river gauges and the currents, for the pin and for the map. It
// hands what it holds to the layer through core/tide/state; the layer never
// sees a provider. The heights work without signal, from the stations alone.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { fetchStations } from '../../adapters/tide-stations/stations';
import { gridRequests, type BBox, type GridRequest } from '../../core/geo/grid-request';
import { heightsAt, planMap, type Plan } from '../../core/tide/map';
import { SECHELT_STATION, showsRivers } from '../../core/tide/places';
import { at, type Series } from '../../core/tide/series';
import { setTideState, tideState } from '../../core/tide/state';
import { stationNamed, stationTide, type TideStation, type TideStations } from '../../core/tide/stations';
import { maybeOpen, middleOf, onMap, openSea, waterAt } from '../../core/tide/water';
import { HEIGHT } from '../../core/tide/colours';
import { rampColor } from '../../core/color/ramp';
import { stationTag, tideDrawField, tideRenderStyle } from '../../layers/tide';
import { TypedRateLayer, type ShapeField } from '../../render/grid-gl/typed-rate-layer';
import type { MercatorWind } from '../map/wind-field';
import type { Currents } from '../../core/tide/currents';
import { ageText, runAgeHours } from '../../core/time/run-age';
import { formatMinutesAgo } from '../../core/units/format';
import { onScreen } from '../map/on-screen';
import { savedOnlyActive } from '../data/connection';
import { setupMarks } from './marks';
import { fewAtATime } from './kept';
import { loadRivers, riverFailure, type Rivers } from './rivers';
import * as sea from './sea';
import * as currents from './currents';
import { streaks } from './streaks';
import { shownAt, waterShapes, wetIn } from './water-shape';

export interface TideOptions {
  settings(): Record<string, string | boolean>;
  pin(): { lat: number; lon: number; elevation: number | null } | null;
  /** New values at the pin: the readout, chart and details redraw. */
  onData(): void;
  /** The hours the time line has changed. */
  onSteps(): void;
  /** The water's run over the view for the moving streaks, or null for none. */
  /** The water's run over the view, and where the map shows water (Web Mercator; null: not known yet). */
  onFlow(w: MercatorWind | null, wet?: (x: number, y: number) => boolean | null): void;
  /** A station's tag was tapped. */
  pick(p: { lng: number; lat: number; name: string }): void;
}

const H = 3_600_000, DAY = 24 * H;
/** How far back and ahead the time line goes. */
const BACK = 24 * H, AHEAD = 10 * DAY;
/** Below this zoom the forecast's sea is drawn as it is: a station is a point there. */
const STATIONS_FROM = 5;
/** Squares across the finest map grid. */
const SQUARES = 220;
/** Hours read ahead once the map rests, so that Play and the time line follow at once. */
const READ_AHEAD = 24;
const SETTLE_MS = 250;
/** How long the card waits for the weather's part before it shows the tide alone. */
const WAIT_MS = 6_000;
/** The pin's part is asked for again after this long; what is still fresh comes from memory. */
const PIN_AGAIN_MS = 60_000;
/** The water's shape follows a map at rest this soon. */
const SHAPE_MS = 80;
/** At most this often are the colours drawn anew while the map moves. */
const MOVING_MS = 250;
const KNOT = 1.943844;
/** Older than this, a source is behind: the gauges send every hour or so, the sea forecast runs twice a day, ECCC's currents two to four times, the world's once and half a day late. */
const STALE_GAUGE = 6 * H, STALE_SEA = 30 * H, STALE_WORLD = 48 * H;
/** Hours of currents read ahead, by the width of the view (degrees): wide ones are large files. */
const FLOW_AHEAD: readonly (readonly [number, number])[] = [[12, 24], [40, 10], [100, 4], [Infinity, 0]];

export function setupTide(map: MapLibreMap, opts: TideOptions) {
  const shown = (): 'height' | 'flow' => (opts.settings().shown === 'flow' ? 'flow' : 'height');
  const fill = new TypedRateLayer('tide-grid', tideRenderStyle(shown()));
  setTideState({ shown: shown() });
  let active = false, cursor: Date | null = null;
  const online = () => navigator.onLine && !savedOnlyActive();

  // ---- the stations: read when the layer is first shown
  let all: TideStations | null = null, reading: Promise<void> | null = null, stationsFailed = false;
  function readStations(): Promise<void> {
    reading ??= fetchStations(import.meta.env.BASE_URL).then((got) => { all = got; stationsFailed = false; setTideState({ all: got }); })
      .catch((err) => { console.warn('tide stations unavailable', err); stationsFailed = true; reading = null; setTideState({ problem: 'The tide stations did not load' }); });
    return reading;
  }

  // ---- the pin
  let pinKey = '', pinSeq = 0, pinAt = 0;
  /** The pin's part being read now: the map's hours ahead wait for it. */
  let pinJob: Promise<void> = Promise.resolve();
  const loadPin = () => (pinJob = readPin());
  async function readPin() {
    const p = opts.pin();
    if (!p || !all) return;
    let water = waterAt(all, p.lat, p.lon, p.elevation);
    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`, place = `${key}|${water.kind}|${water.name}`;
    const moved = place !== pinKey, mine = ++pinSeq;
    pinAt = Date.now();
    pinKey = place;
    if (moved) { setTideState({ water, surge: null, surgeRun: null, flow: null, open: null, openRun: null, problem: null, waiting: true }); opts.onData(); }
    // A pin on land has no tide, however near the sea.
    water = onMap(water, await shownAt(p.lat, p.lon));
    if (mine !== pinSeq) return;
    // Still waiting: an earlier reading of this pin gave way to this one before it could say.
    if (moved || tideState().waiting || water.on) setTideState({ water, ...(water.on ? { flow: 'none' as const } : {}), waiting: water.kind === 'sea' || maybeOpen(water, p.elevation) });
    if (water.on) { setTideState({ problem: null }); done(); return; }
    if (!online()) { setTideState({ problem: water.kind === 'none' ? 'The open sea needs a connection' : 'Tide only: the weather’s part needs a connection', waiting: false }); done(); return; }
    if (maybeOpen(water, p.elevation)) {
      const open = await currents.openLevelAt(p.lat, p.lon);
      if (mine !== pinSeq) return;
      if (open && open !== 'none') { water = openSea(water); setTideState({ water, open: open.level, openRun: open.run, waiting: false }); opts.onData(); }
      else { setTideState({ water, open: null }); if (water.kind === 'none') setTideState({ waiting: false, ...(open ? {} : { problem: `No word on the open sea (${currents.flowFailure() ?? 'no answer'})` }) }); }
    }
    const jobs: Promise<void>[] = [];
    if (water.kind === 'river' || water.kind === 'lake') jobs.push(rivers());
    if (water.kind === 'sea') jobs.push((async () => {
      // The tide alone would stand for a moment, then jump: the card waits a little for the weather's part, not for long.
      const wait = window.setTimeout(() => { if (mine === pinSeq && tideState().waiting) { setTideState({ waiting: false }); opts.onData(); } }, WAIT_MS);
      const run = await sea.levelRun(), surge = run && await sea.surgeAt(run, water.station!.lat, water.station!.lon, (s) => { if (mine === pinSeq && !tideState().surge) { setTideState({ surge: s, surgeRun: run.run, waiting: false, problem: null }); opts.onData(); } });
      clearTimeout(wait);
      if (mine !== pinSeq) return;
      setTideState({ waiting: false });
      setTideState(surge ? { surge, surgeRun: run!.run, problem: null } : { problem: `Tide only: no word on the weather’s part (${sea.seaFailure() ?? 'no answer'})` });
    })());
    if (shown() === 'flow') jobs.push((async () => {
      const flow = await currents.flowAt(p.lat, p.lon, (f) => { if (mine === pinSeq && tideState().flow === null) { setTideState({ flow: f }); opts.onData(); } });
      if (mine !== pinSeq) return;
      setTideState({ flow, ...(flow ? {} : { problem: `No word on the currents (${currents.flowFailure() ?? 'no answer'})` }) });
    })());
    await Promise.all(jobs);
    if (mine === pinSeq) done();
  }
  function done() {
    document.body.dataset.tidePin = tideState().water?.kind ?? 'none';
    opts.onData();
  }

  // ---- the rivers
  let river: Rivers | null = null, riverAt = 0, riverAsked: Promise<void> | null = null;
  function rivers(): Promise<void> {
    if (!all || !online() || (river && Date.now() - riverAt < 20 * 60_000)) return Promise.resolve();
    riverAsked ??= loadRivers(all).then((got) => {
      if (got) { river = got; riverAt = Date.now(); setTideState({ rivers: got.levels, read: got.read }); } else setTideState({ problem: `The river gauges did not answer (${riverFailure() ?? 'no readings'})` });
    }).finally(() => { riverAsked = null; });
    return riverAsked;
  }

  // ---- the map
  let timer = 0, shapeTimer = 0, seq = 0;
  const plans = new Map<string, Plan>();
  const flat = (): BBox => { const b = onScreen(map); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; };
  function planOf(req: GridRequest): Plan {
    let p = plans.get(req.key);
    if (!p) {
      const [w, s, e, n] = req.bbox, step = Math.max(req.spacing, Math.max(e - w, n - s) / SQUARES);
      p = planMap(all!, req.bbox, Math.min(SQUARES, Math.max(2, Math.round((e - w) / step))), Math.min(SQUARES, Math.max(2, Math.round((n - s) / step))));
      plans.set(req.key, p);
      if (plans.size > 4) plans.delete(plans.keys().next().value!);
    }
    return p;
  }
  const requests = () => gridRequests(flat(), map.getZoom());
  const inlet = () => stationNamed(all!, SECHELT_STATION, 49.48, -123.76);
  /** The level of a river gauge, Pitt Lake or Sechelt Inlet from its own middle. */
  function own(t: number, surge: Series | null): (of: string) => number {
    return (of) => {
      if (of === 'Sechelt Inlet') { const s = inlet(), w = at(surge, t); return s ? stationTide(all!, s, t) + (Number.isFinite(w) ? w : 0) : NaN; }
      const s = river?.levels.get(of);
      return s ? at(s, t) - middleOf(s).middle : NaN;
    };
  }

  /** The box the colours on the map cover; a map that moves out of it gets new ones on the way, not only once it rests. */
  let drawn: BBox | null = null, drawnAt = 0;
  /** The heights on the map now, for the colour of the waves drawn over them. */
  let heights: { bbox: BBox; nx: number; ny: number; values: Float32Array }[] = [];
  function drawMoving() {
    const [w, s, e, n] = flat(), now = performance.now();
    if (now - drawnAt < MOVING_MS || (drawn && w >= drawn[0] && s >= drawn[1] && e <= drawn[2] && n <= drawn[3])) return;
    draw();
    drawnAt = performance.now();
  }

  function draw() {
    if (!active || !cursor || !all) return;
    const t = new Date(Math.round(cursor.getTime() / H) * H);
    if (shown() === 'flow') { drawFlow(t); return; }
    const run = online() ? sea.heldLevelRun() : null, far = map.getZoom() < STATIONS_FROM, about = tideState();
    const reqs = requests(), held = reqs.map((req) => (sea.covers(run, t) ? sea.heldSea(run, req, t, far) : null));
    // A view whose own grid is still on its way takes the whole sea's, coarser: the colours stay while the map zooms.
    const world = held.includes(null) && sea.covers(run, t) ? sea.heldWorld(run, t) : null;
    const forecast = held.some((g) => g) || !!world;
    heights = [];
    const draws = (f: { bbox: readonly [number, number, number, number]; nx: number; ny: number; values: Float32Array; cover?: Float32Array | undefined }, key: string) => { heights.push({ ...f, bbox: [...f.bbox] }); return tideDrawField(f, 'height', key); };
    if (far) fill.setFields((world ? reqs.map((req) => ({ req, g: world.sea, key: `the whole sea|${req.shift}` })) : reqs.flatMap((req, i) => (held[i] ? [{ req, g: held[i].sea, key: req.key }] : [])))
      .map(({ req, g, key }) => draws({ ...g, bbox: shifted(g.bbox, req) }, key)));
    else fill.setFields(reqs.map((req, i) => {
      const got = held[i] ?? world, f = heightsAt(all!, planOf(req), t.getTime(), got?.sea ?? null, got?.surge ?? null, own(t.getTime(), about.surge));
      return draws({ ...f, bbox: shifted(req.bbox, req) }, req.key);
    }));
    drawn = [Math.min(...reqs.map((q) => q.bbox[0] + q.shift)), Math.min(...reqs.map((q) => q.bbox[1])), Math.max(...reqs.map((q) => q.bbox[2] + q.shift)), Math.max(...reqs.map((q) => q.bbox[3]))];
    document.body.dataset.tideMap = forecast ? 'forecast' : far ? 'none' : 'stations';
  }
  /** The colour the height has at a place, or null where none is drawn. */
  function colourAt(lon: number, lat: number): readonly number[] | null {
    for (const { bbox: [w, s, e, n], nx, ny, values } of heights) {
      const x = lon - 360 * Math.floor((lon - w) / 360), v = x < e && lat >= s && lat < n ? values[Math.floor(((lat - s) / (n - s)) * ny) * nx + Math.floor(((x - w) / (e - w)) * nx)] : undefined;
      if (v !== undefined && Number.isFinite(v)) return rampColor(HEIGHT, v).slice(0, 3);
    }
    return null;
  }
  const shifted = (b: readonly [number, number, number, number], req: GridRequest): [number, number, number, number] => [b[0] + req.shift, b[1], b[2] + req.shift, b[3]];

  let shapes: readonly (ShapeField | null)[] = [];
  const wet = (x: number, y: number) => wetIn(shapes, x, y);
  function drawFlow(t: Date) {
    drawn = flat();
    const parts = (online() ? requests() : []).flatMap((req) => {
      // Coarser currents until this view's own are in.
      const got = currents.heldCurrents(req.bbox, t) ?? currents.standIn(req.bbox, t);
      return got ? [{ ...got, bbox: shifted(got.bbox, req) }] : [];
    });
    fill.setFields(parts.map((c: Currents) => tideDrawField({ ...c, values: c.east.map((u, k) => Math.hypot(u, c.north[k]!) * KNOT) }, 'flow', `${c.bbox.join(',')}|${c.nx}`)));
    opts.onFlow(parts.length ? streaks(parts, flat()) : null, wet);
    document.body.dataset.tideMap = parts.length ? 'forecast' : 'none';
  }

  /** The hours of the time line: a day back and as far as the sea's forecast goes; the currents end sooner, and their chart says so. */
  function steps(): Date[] {
    const from = Math.floor((Date.now() - BACK) / H) * H, end = sea.heldLevelRun()?.to.getTime() ?? from + BACK + AHEAD;
    return Array.from({ length: Math.round((end - from) / H) + 1 }, (_, k) => new Date(from + k * H));
  }
  let line = '';
  /** Tells the time line only when its hours are others: it redraws the fills, which come back here. Told every time, the layer went round three times a second for as long as it was open (Dec 31 2026). */
  function tellSteps() { const l = steps(), k = `${l[0]!.getTime()}|${l.length}`; if (k !== line) { line = k; opts.onSteps(); } }

  /** Reads the time's own numbers, draws them (`drawn`), then reads the hours after it. */
  async function load(t0: Date, drawn = () => {}) {
    delete document.body.dataset.tideAhead;
    const mine = ++seq, t = new Date(Math.round(t0.getTime() / H) * H), here = () => mine === seq && active;
    if (!online()) { draw(); return; }
    if (shown() === 'height' && showsRivers(flat())) void rivers().then(() => { if (here()) draw(); });
    if (shown() === 'flow') { await loadFlow(t, here, drawn); return; }
    const run = await sea.levelRun();
    if (!run || !here()) { if (here()) { draw(); opts.onData(); } return; }
    tellSteps();
    const reqs = requests(), far = map.getZoom() < STATIONS_FROM;
    const read = async (h: Date) => { if (!here() || !sea.covers(run, h)) return; await Promise.all(reqs.map((r) => sea.seaAt(run, r, h, far))); };
    await read(t);
    if (!here()) return;
    draw();
    drawn();
    opts.onData();
    // What a zoomed map stands on until its own numbers come.
    if (sea.covers(run, t)) await sea.worldAt(run, t);
    if (!here()) return;
    await pinJob;
    await fewAtATime(Array.from({ length: READ_AHEAD }, (_, k) => new Date(t.getTime() + (k + 1) * H)), 2, read);
    if (here()) document.body.dataset.tideAhead = 'ready';
  }

  async function loadFlow(t: Date, here: () => boolean, drawn: () => void) {
    const reqs = requests(), view = flat(), read = async (h: Date) => { if (here()) await Promise.all(reqs.map((r) => currents.currentsAt(r.bbox, h))); };
    await read(t);
    if (!here()) return;
    draw();
    drawn();
    opts.onData();
    await currents.readAround(reqs.length === 1 ? reqs[0]!.bbox : view, t);
    if (!here()) return;
    await pinJob;
    const ahead = FLOW_AHEAD.find(([width]) => view[2] - view[0] <= width)![1];
    await fewAtATime(Array.from({ length: ahead }, (_, k) => new Date(t.getTime() + (k + 1) * H)), 2, read);
    if (here()) document.body.dataset.tideAhead = 'ready';
  }

  /** The water's shape and the stations' tags, for where the map is now. */
  const water = waterShapes((next) => { shapes = next; if (active) fill.setShapes(next); });
  function shape() {
    if (!active) return;
    void water.settled(flat(), map.getZoom());
    tagStations();
  }
  function shapeSoon() { clearTimeout(shapeTimer); shapeTimer = window.setTimeout(shape, SHAPE_MS); }
  map.on('move', () => { if (!active) return; water.moving(flat(), map.getZoom()); drawMoving(); });
  map.on('moveend', () => { if (active) shapeSoon(); });

  const levelNow = (s: TideStation, t: number): number => {
    const run = sea.heldLevelRun(), hour = new Date(Math.round(t / H) * H);
    const req = requests().find((r) => s.lon + r.shift >= r.bbox[0] + r.shift && s.lon <= r.bbox[2] && s.lat >= r.bbox[1] && s.lat <= r.bbox[3]);
    const surge = req && sea.covers(run, hour) ? sea.heldSea(run, req, hour, false)?.surge : null;
    if (!surge) return stationTide(all!, s, t);
    const i = Math.min(surge.nx - 1, Math.max(0, Math.floor(((s.lon - surge.bbox[0]) / (surge.bbox[2] - surge.bbox[0])) * surge.nx))), j = Math.min(surge.ny - 1, Math.max(0, Math.floor(((s.lat - surge.bbox[1]) / (surge.bbox[3] - surge.bbox[1])) * surge.ny)));
    const added = surge.values[j * surge.nx + i]!;
    return stationTide(all!, s, t) + (Number.isFinite(added) ? added : 0);
  };
  const marks = setupMarks(map, {
    value: (s) => { const t = (cursor ?? new Date()).getTime(); return stationTag(levelNow(s, t), s.middle, stationTide(all!, s, t + H / 4) >= stationTide(all!, s, t - H / 4)); },
    pick: (s) => opts.pick({ lng: s.lon, lat: s.lat, name: s.name }),
  });
  function tagStations() {
    if (!active || !all || shown() === 'flow') { marks.clear(); return; }
    const [w, s, e, n] = flat(), at = tideState().water?.station;
    marks.choose(all.list.filter((x) => x !== at && x.lon > w && x.lon < e && x.lat > s && x.lat < n));
  }

  /** Called with every fill update: the layer is on screen (or not), at this cursor time. */
  let settled = () => {};
  async function update(isActive: boolean, t: Date | null, moving = false): Promise<void> {
    const was = active;
    active = isActive;
    cursor = t;
    if (!active) {
      if (was) { clearTimeout(timer); settled(); clearTimeout(shapeTimer); ++seq; line = ''; fill.setFields([]); fill.setShapes(null); marks.clear(); opts.onFlow(null); }
      return;
    }
    setTideState({ cursor: t, shown: shown() });
    if (!was) { fill.setStyle(tideRenderStyle(shown())); water.now(); shapeSoon(); }
    if (!all) {
      if (!stationsFailed || !moving) void readStations().then(() => { if (!active) return; void loadPin(); draw(); if (cursor) load(cursor).catch(console.error); tagStations(); });
      return;
    }
    if (!was) void loadPin().then(tagStations);
    if (!t) return;
    draw();
    marks.values();
    if (moving) return;
    clearTimeout(timer);
    settled();
    await new Promise<void>((done) => {
      settled = done;
      timer = window.setTimeout(() => {
        if (!active) { done(); return; }
        load(t, done).catch(console.error).finally(done);
        // Newer runs and readings, or what did not come the last time.
        if (Date.now() - pinAt > PIN_AGAIN_MS) void loadPin();
      }, SETTLE_MS);
    });
  }

  // The signal came back, or went.
  for (const change of ['online', 'offline']) addEventListener(change, () => { if (!active || !all) return; shapeSoon(); void loadPin(); if (cursor) load(cursor).catch(console.error); });

  return {
    addLayers(before?: string) { map.addLayer(fill, before); },
    update,
    /** The waves may move over the heights; over the flow they would hide which way it runs. */
    waves: { on: () => shown() === 'height', wet, colourAt },
    setCursor(t: Date | null) { cursor = t; setTideState({ cursor: t, shown: shown() }); },
    /** The measured gauges on the map changed: they come before the predicted tags. */
    gaugesShown() { tagStations(); },
    pinMoved() { if (active) void loadPin().then(tagStations); },
    /** The Summary shows the pin's high and low water. */
    forSummary: () => readStations().then(loadPin),
    /** Height or flow was picked. */
    changed() {
      setTideState({ shown: shown() });
      fill.setFields([]);
      fill.setStyle(tideRenderStyle(shown()));
      if (shown() === 'height') opts.onFlow(null);
      void loadPin();
      draw();
      tagStations();
      if (cursor) load(cursor).catch(console.error);
    },
    steps,
    /** What the line under the layer's name says: how old the forecast or the gauges' reading is, or that the tide alone is shown. */
    ageLine(now = new Date()): { text: string; stale: boolean } {
      const st = tideState(), flow = shown() === 'flow';
      if (stationsFailed) return { text: 'Tide stations did not load · tap to retry', stale: true };
      if (!flow && (st.water?.kind === 'river' || st.water?.kind === 'lake')) {
        if (!st.read) return { text: online() ? riverFailure() ?? 'Reading the river gauges…' : 'River gauges · needs a connection', stale: !online() || !!riverFailure() };
        return { text: `Gauges read ${formatMinutesAgo(st.read, now)}`, stale: now.getTime() - st.read.getTime() > STALE_GAUGE };
      }
      if (!flow && st.water?.kind === 'none') return { text: 'No tide at the pin', stale: false };
      if (!flow && online() && st.water && st.water.kind !== 'open' && !st.surge && !st.waiting && !st.problem) return { text: 'Tide only · finding the weather’s part', stale: false };
      const world = !flow && st.water?.kind === 'open', of = flow ? (st.flow && st.flow !== 'none' ? st.flow.of.first : null) : null;
      const run = flow ? of?.run ?? currents.heldOceanRun()?.referenceTime : world ? st.openRun : sea.heldLevelRun()?.run;
      if (run && (flow || world || st.surge || !st.problem)) return { text: `${ageText(runAgeHours(run, now))}${online() ? '' : ' · offline'}`, stale: now.getTime() - run.getTime() > (world || (flow && of?.short !== 'CIOPS' && of?.short !== 'CAPS') ? STALE_WORLD : STALE_SEA) };
      if (!online()) return { text: flow ? 'Flow · needs a connection' : 'Tide only · works offline', stale: flow };
      return (flow ? currents.flowFailure() : sea.seaFailure()) ? { text: flow ? 'No word on the currents' : 'Tide only · no sea forecast', stale: true }
        : !flow && st.problem ? { text: 'Tide only · no weather part', stale: true } : { text: 'Finding the sea forecast…', stale: false };
    },
    /** The card's source button. */
    short(): string {
      const { water: at, flow } = tideState(), kind = at?.kind;
      return shown() === 'flow' ? (flow && flow !== 'none' ? flow.of.first.short : 'Currents') : kind === 'open' ? 'Mercator' : kind === 'river' || kind === 'lake' ? 'River gauges' : tideState().surge || tideState().waiting ? 'Tide + weather' : 'Tide';
    },
    /** The parts it is made of, for the source menu. */
    sourceRows(now = new Date()) {
      const age = (r: { run: Date } | null) => (r ? ageText(runAgeHours(r.run, now)) : 'not loaded'), read = tideState().read, ciops = (['salish', 'west', 'east'] as const).map((id) => currents.heldRun(id)).find((r) => r) ?? null, ocean = currents.heldOceanRun();
      return [
        { id: 'tide-stations', label: 'Tide stations', detail: 'TICON-4 and NOAA · worked out on the phone', age: 'any date' },
        { id: 'eccc-gdsps', label: 'ECCC GDSPS', detail: 'Sea level and the weather’s part · 15 km · 10 days', age: age(sea.heldLevelRun()) },
        { id: 'eccc-ciops', label: 'ECCC CIOPS', detail: 'Flow off BC and Atlantic Canada · 500 m to 2 km · 2 days', age: age(ciops) },
        { id: 'eccc-caps', label: 'ECCC CAPS', detail: 'Flow in the Arctic and Hudson Bay · 3 km · 2 days', age: age(currents.heldRun('arctic')) },
        { id: 'openmeteo-ocean', label: 'Mercator Ocean', detail: 'Flow and the open sea’s tide, the world · 8 km · 9 days', age: age(ocean && { run: ocean.referenceTime }) },
        { id: 'eccc-gauges', label: 'River gauges', detail: 'Water Survey of Canada · the Fraser and the Pitt', age: read ? formatMinutesAgo(read, now) : 'not loaded', elsewhere: !showsRivers(flat()) },
      ];
    },
    needsRetry: () => stationsFailed,
    retry() { void readStations().then(() => { void loadPin(); if (cursor) load(cursor).catch(console.error); }); },
  };
}
