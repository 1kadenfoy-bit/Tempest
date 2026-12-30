// The Clouds layer's wiring: the forecast's air over the map for the hour
// under the cursor, turned into clouds for the map's drawing
// (render/effects/cloud-volume-layer.ts), and the air over the pin through
// time and along a slice, for the card. It hands what it holds to the layer
// through core/clouds/state; the layer never sees a provider.
//
// The same drawing is the Clouds switch of the map panel, over any layer.
//
// The model is the one the time line gives for the hour (Auto by area, or the
// model picked by hand), read from the files with its height data. Online only.
// Asked politely: the map's box is snapped outward so small pans reuse it, the
// last few hours are kept in memory, a drag reads nothing new, and the pin is
// one request to the point service (its map files, every third hour for two
// days, when that does not answer).
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { leansOver, onScreen, placesUnder } from '../map/on-screen';
import { cloudVariables, fetchCloudAir, fetchCloudPointApi, fetchCloudPointFiles, fetchModelGround, type PointAir } from '../../adapters/openmeteo-maps/cloud-air';
import { MODELS, type ModelId } from '../../adapters/openmeteo-maps/models';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { decksOf, overGround, skyCover, type AirLevel, type Deck } from '../../core/clouds/clouds';
import { cellAt, columnAt, makeVolume, type AirBox, type CloudVolume } from '../../core/clouds/volume';
import { boxAround, columnsAlong, sidePlaces, type Side } from '../../core/clouds/slice';
import { cloudState, setCloudState } from '../../core/clouds/state';
import { mercX, mercY } from '../../core/geo/mercator';
import { nearestStep } from '../../core/sources/plan';
import { segmentAt, type Segment, type Timeline } from '../../core/time/timeline';
import { formatElevation, formatElevationNumber } from '../../core/units/format';
import { CloudVolumeLayer, outsideClear, type CloudGround } from '../../render/effects/cloud-volume-layer';
import { cachedFetch } from '../data/api-cache';
import { savedOnlyActive } from '../data/connection';
import { failureReason } from '../data/kept-fetch';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import { colorToken, type Theme } from '../theme/tokens';

export interface CloudOptions {
  pin(): { lat: number; lon: number; elevation: number | null } | null;
  /** The map's time line and the pin's. */
  timeline(): Timeline;
  pinTimeline(): Timeline;
  /** A model's newest run: its files with height data. */
  run(model: string): RunMetadata | undefined;
  /** The hour the map shows for a cursor time. */
  mapTime(t: Date): Date;
  theme(): Theme;
  /** The direction the card's side view runs. */
  side(): Side;
  /** Says the map's clouds are on their way; null once they are not. */
  waiting(text: string | null): void;
  /** New values: the readout, chart and details redraw. */
  onData(): void;
}

type Box = AirBox['bbox'];
interface Held { air: AirBox; volume: CloudVolume; model: string; step: Date }

/** The volume's most cells a side: clouds are soft, and the model's cells are 2.5 km at best. */
const MOST_CELLS = 110;
/** The slice's reach each side of the pin, and its columns. */
const HALF_KM = 22;
const SLICE_CELLS = 36;
const GROUND_POINTS = 180;
/** Heights are said to the nearest 100 m: the forecast does not know them better. */
const hundred = (m: number) => Math.round(m / 100) * 100;
/** Clouds slower than this are said to be on their way. */
const WAIT_MS = 1200;
const LABELS = 'cloud-names';
/** A leaning view sees to the next ranges however close it is: clouds are read at least this far out (km). */
const LEANING_KM = 25;

export function setupClouds(map: MapLibreMap, opts: CloudOptions) {
  const layer = new CloudVolumeLayer();
  /** Clouds are on the map: the layer is shown, or the map panel's switch is on. */
  let drawn = false;
  /** The Clouds layer itself is shown (its card, its names on the map). */
  let active = false;
  let cursor: Date | null = null;
  const held = new Map<string, Promise<Held>>();
  let shown: Held | null = null;
  let seq = 0;
  let mosaicKey = '';

  const online = () => navigator.onLine && !savedOnlyActive();

  /** The run and step to read for a time, from a time line. */
  function source(tl: Timeline, t: Date): { run: RunMetadata; step: Date; model: ModelId } | null {
    const seg = segmentAt(tl, t);
    const run = seg ? opts.run(seg.model) : undefined;
    const step = run ? nearestStep(run.validTimes, t, true) : null;
    return seg && run && step ? { run, step, model: seg.model as ModelId } : null;
  }

  // ---- The map ----------------------------------------------------------------------

  /** The box to read: the screen and a margin (with the pin's side view), snapped outward; a tilted view's far distance is cut at four screen widths. */
  function boxInView(): Box {
    const b = onScreen(map), c = map.getCenter();
    const canvas = map.getCanvas();
    const wide = Math.min(360, (canvas.clientWidth / (512 * 2 ** map.getZoom())) * 360);
    const reach = wide * 2.2, tall = reach * Math.max(1, canvas.clientHeight / canvas.clientWidth) * Math.cos((c.lat * Math.PI) / 180);
    const far = leansOver(map) ? LEANING_KM / 111.32 : 0, farLon = far / Math.max(0.05, Math.cos((c.lat * Math.PI) / 180));
    const w = Math.min(c.lng - farLon, Math.max(b.getWest(), c.lng - reach)), e = Math.max(c.lng + farLon, Math.min(b.getEast(), c.lng + reach));
    const s = Math.min(c.lat - far, Math.max(b.getSouth(), c.lat - tall)), n = Math.max(c.lat + far, Math.min(b.getNorth(), c.lat + tall));
    const m = 0.2;
    const span = Math.max(e - w, n - s);
    const snap = [0.25, 0.5, 1, 2, 5, 10, 20].find((x) => x >= span / 4) ?? 30;
    const out = (v: number, up: boolean) => (up ? Math.ceil(v / snap) : Math.floor(v / snap)) * snap;
    let read: Box = [w - (e - w) * m, s - (n - s) * m, e + (e - w) * m, n + (n - s) * m];
    // Round a pin on the map, far enough for its side view in any direction, so both come from one reading.
    const pin = active ? opts.pin() : null;
    if (pin && pin.lon > read[0] && pin.lon < read[2] && pin.lat > read[1] && pin.lat < read[3]) {
      const line = boxAround([...sidePlaces(pin, 'ew', HALF_KM, 2), ...sidePlaces(pin, 'ns', HALF_KM, 2)]);
      read = [Math.min(read[0], line[0]), Math.min(read[1], line[1]), Math.max(read[2], line[2]), Math.max(read[3], line[3])];
    }
    const box: Box = [out(read[0], false), Math.max(-85, out(read[1], false)), out(read[2], true), Math.min(85, out(read[3], true))];
    return box[2] - box[0] >= 360 ? [-180, box[1], 180, box[3]] : box;
  }

  function cells(box: Box, gridKm: number): { nx: number; ny: number; mean: boolean } {
    const wKm = (box[2] - box[0]) * 111.32 * Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180), hKm = (box[3] - box[1]) * 111.32;
    const step = Math.max(gridKm * 0.9, wKm / MOST_CELLS, hKm / MOST_CELLS);
    return { nx: Math.max(4, Math.round(wKm / step)), ny: Math.max(4, Math.round(hKm / step)), mean: step > gridKm * 4 };
  }

  function load(src: NonNullable<ReturnType<typeof source>>, box: Box, key: string): Promise<Held> {
    let p = held.get(key);
    if (p) { held.delete(key); held.set(key, p); return p; }
    const { nx, ny, mean } = cells(box, MODELS[src.model].gridKm);
    p = airOver(src.run, src.step, box, nx, ny, mean).then((air) => ({ air, volume: makeVolume(air), model: src.model, step: src.step }));
    p.catch(() => held.delete(key));
    held.set(key, p);
    while (held.size > 8) held.delete(held.keys().next().value!);
    return p;
  }

  /** The files hold longitudes from −180 to 180: a box past that line is read a turn away and put back. */
  async function airOver(run: RunMetadata, step: Date, box: Box, nx: number, ny: number, mean: boolean): Promise<AirBox> {
    const mid = (box[0] + box[2]) / 2;
    const turn = Math.round(mid / 360) * 360;
    const asked: Box = [Math.max(-180, box[0] - turn), box[1], Math.min(180, box[2] - turn), box[3]];
    const got = await fetchCloudAir(run, step, asked, nx, ny, mean);
    return { ...got, bbox: [asked[0] + turn, box[1], asked[2] + turn, box[3]] };
  }

  /** A step's picture of the clouds, by name: the run, the step and the box. */
  const volumeKey = (src: NonNullable<ReturnType<typeof source>>, box: Box) => `${src.run.model}@${src.run.referenceTime.toISOString()}|${src.step.toISOString()}|${box.join(',')}`;

  async function showMap(moving: boolean) {
    const mine = ++seq;
    const t = cursor ? opts.mapTime(cursor) : null;
    if (!t || !online()) { if (!online()) clear('The clouds need a connection'); return; }
    const src = source(opts.timeline(), t);
    if (!src) { if (opts.timeline().segments.length) clear(null); return; }
    if (!cloudVariables(src.run).length) { clear(`${MODELS[src.model].label} has no humidity by height, so no clouds`); return; }
    const box = boxInView();
    const key = volumeKey(src, box);
    // During a drag: only what is already here.
    if (moving && !held.has(key)) return;
    document.body.dataset.clouds = 'loading';
    // About a megabyte in a hundred pieces: several seconds on a phone, with nothing on the map to show for it.
    const slow = window.setTimeout(() => { if (mine === seq && active) opts.waiting(shown ? 'Loading the clouds of this hour…' : 'Loading the clouds on the map…'); }, WAIT_MS);
    let got: Held;
    try {
      got = await load(src, box, key);
    } catch (err) {
      if (mine !== seq) return;
      console.warn('no clouds for the map', err);
      clear(`The clouds did not come (${failureReason(err)})`, 'error');
      askAgain();
      return;
    } finally {
      window.clearTimeout(slow);
      if (mine === seq) opts.waiting(null);
    }
    if (mine !== seq || !drawn) return;
    tries = 0;
    if (shown !== got) {
      shown = got;
      layer.setVolume(got.volume);
      setCloudState({ source: { label: MODELS[got.model as ModelId].label, gridKm: MODELS[got.model as ModelId].gridKm } });
    }
    document.body.dataset.clouds = got.volume.any ? 'ready' : 'none';
    document.body.dataset.cloudsStep = `${got.model}@${got.step.toISOString()}`;
    look();
    opts.onData();
    if (!moving) void loadGround(got.air.bbox);
  }

  /** The hours Play comes to next, read into memory. */
  function readAhead(times: readonly Date[]): void {
    if (!drawn || !online()) return;
    for (const t of times) {
      const src = source(opts.timeline(), opts.mapTime(t));
      if (!src || !cloudVariables(src.run).length) continue;
      const box = boxInView();
      load(src, box, volumeKey(src, box)).catch(() => undefined);
    }
  }

  /** Clouds that did not come (a weak signal, the app put away half way) are asked for again: soon, then less often, and when the app or the signal is back. */
  let tries = 0;
  let again = 0;
  function askAgain() {
    window.clearTimeout(again);
    if (tries < 3) again = window.setTimeout(() => { if (!document.hidden && drawn && !shown) { tries++; void showMap(false); } }, 20_000 * 3 ** tries);
  }
  function back() {
    if (document.hidden || !drawn) return;
    if (!shown) { tries = 0; void showMap(false); }
    if (active) { void loadPin(); void loadSlice(); }
  }
  document.addEventListener('visibilitychange', back);
  window.addEventListener('online', back);

  function clear(problem: string | null, state = 'none') {
    if (shown) layer.setVolume(null);
    shown = null;
    names([]);
    setCloudState({ view: null, ...(problem ? { problem } : {}) });
    document.body.dataset.clouds = state;
    opts.onData();
  }

  /** The ground over the box, for peaks to poke through: one or two screens of points. */
  async function loadGround(box: Box) {
    const key = box.join(',');
    if (key === mosaicKey) return;
    mosaicKey = key;
    const zoom = Math.max(0, Math.floor(Math.log2(360 / (box[2] - box[0]))) + 1);
    const m = await elevationMosaic(box, zoom).catch(() => null);
    if (!m || key !== mosaicKey) { if (!m) mosaicKey = ''; return; }
    layer.setGround(shrink(m, 512));
    look();
  }

  // ---- In view, and the names on the map --------------------------------------------

  const groundOf = (g: CloudGround | null, lon: number, lat: number): number => {
    if (!g) return 0;
    const x = Math.floor(((mercX(lon) - g.merc[0]) / (g.merc[2] - g.merc[0])) * g.width), y = Math.floor(((mercY(lat) - g.merc[1]) / (g.merc[3] - g.merc[1])) * g.height);
    return x >= 0 && y >= 0 && x < g.width && y < g.height ? Math.max(0, g.data[y * g.width + x]!) : 0;
  };
  let ground: CloudGround | null = null;
  function shrink(m: Mosaic, most: number): CloudGround {
    const f = Math.max(1, m.width / most, m.height / most);
    const width = Math.floor(m.width / f), height = Math.floor(m.height / f);
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = Math.max(0, m.data[Math.floor((y + 0.5) * f) * m.width + Math.floor((x + 0.5) * f)]!);
    ground = { merc: m.merc, width, height, data };
    return ground;
  }

  interface Name { lon: number; lat: number; deck: Deck }
  /** Looks at the clouds over a spread of places on screen: how much is covered, the lowest, and each kind's best place for its name. */
  function look() {
    if (!shown) return;
    const canvas = map.getCanvas();
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const sheet = document.getElementById('sheet')?.getBoundingClientRect().top ?? H;
    let covered = 0, n = 0;
    let lowest: number | null = null;
    const best: { score: number; name: Name; x: number; y: number }[] = [];
    const pin = opts.pin();
    const at = pin ? map.project([pin.lon, pin.lat]) : null;
    const placeUnder = placesUnder(map), drawnAt = outsideClear(map, layer.isSolid);
    for (let a = 0; a < 9; a++) {
      for (let b = 0; b < 12; b++) {
        const x = ((a + 0.5) / 9) * W, y = ((b + 0.5) / 12) * H;
        const p = placeUnder(x, y);
        const cell = p && cellAt(shown.air, p.lng, p.lat);
        if (!cell) continue;
        const decks = decksOf(columnAt(shown.air, ...cell), groundOf(ground, p.lng, p.lat));
        n++;
        covered += skyCover(decks).total;
        if (decks[0] && (lowest === null || decks[0].base < lowest)) lowest = decks[0].base;
        // Names stay clear of the top bar, the card and the screen's edges.
        if (y < 150 || y > sheet - 40 || a === 0 || a === 8) continue;
        if (!drawnAt(p.lng, p.lat)) continue;
        // Over raised ground a place shows above or below where the flat reckoning has it.
        const q = decks.length && leansOver(map) ? map.project([p.lng, p.lat]) : { x, y };
        if (at && Math.abs(at.x - q.x) < 90 && q.y > at.y - 80 && q.y < at.y + 40) continue;
        for (const deck of decks) best.push({ score: deck.cover * 2 + (deck.top - deck.base) / 4000 - Math.hypot(x / W - 0.45, y / H - 0.35), name: { lon: p.lng, lat: p.lat, deck }, x: q.x, y: q.y });
      }
    }
    setCloudState({ view: n ? { covered: covered / n, lowest } : null });
    // Each kind once, the clearest first, apart from each other.
    const picked: typeof best = [];
    for (const b of best.sort((p, q) => q.score - p.score)) {
      if (picked.length === 4) break;
      if (!picked.some((p) => p.name.deck.kind === b.name.deck.kind || (Math.abs(p.x - b.x) < 120 && Math.abs(p.y - b.y) < 60))) picked.push(b);
    }
    names(active ? picked.map((x) => x.name) : []);
  }

  /** Leaning over the mountains a cloud's name gives the heights it stands between; looking down, how thick it is. */
  const noteOf = (d: Deck) => (leansOver(map)
    ? `${formatElevationNumber(hundred(d.base))} to ${formatElevation(hundred(d.top))}`
    : `${formatElevation(Math.max(100, hundred(d.top - d.base)))} thick`);

  function names(list: Name[]) {
    const src = map.getSource<GeoJSONSource>(LABELS);
    void src?.setData({
      type: 'FeatureCollection',
      features: list.map(({ lon, lat, deck }) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { name: deck.kind, note: noteOf(deck) },
      })),
    });
  }

  // ---- The pin ------------------------------------------------------------------------
  let pinKey = '';
  let pinSeq = 0;

  async function loadPin() {
    const p = opts.pin();
    if (!p) return;
    if (!online()) { setCloudState({ air: null, problem: 'The clouds need a connection' }); opts.onData(); return; }
    const segs = opts.pinTimeline().segments.flatMap((s): { seg: Segment; run: RunMetadata }[] => {
      const run = opts.run(s.model);
      return run && cloudVariables(run).length ? [{ seg: s, run }] : [];
    });
    if (!segs.length) {
      const first = opts.pinTimeline().segments[0];
      if (first) { setCloudState({ air: null, problem: `${MODELS[first.model as ModelId]?.label ?? first.model} has no humidity by height, so no clouds` }); opts.onData(); }
      return;
    }
    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}|${segs.map((s) => `${s.seg.model}@${s.run.referenceTime.toISOString()}`).join(',')}`;
    if (key === pinKey) return;
    pinKey = key;
    const mine = ++pinSeq;
    setCloudState({ air: null, problem: null });
    opts.onData();
    const parts: { times: Date[]; columns: AirLevel[][] }[] = [];
    let failed: unknown = null;
    for (const { seg, run } of segs) {
      // The run's own steps inside this model's stretch (GDPS's height data comes every 3 hours).
      const from = seg.steps[0]!.getTime(), to = seg.steps[seg.steps.length - 1]!.getTime();
      const times = run.validTimes.filter((t) => t.getTime() >= from && t.getTime() <= to);
      if (!times.length) continue;
      const ground = fetchModelGround(run.model, p.lat, p.lon);
      const over = async (air: Promise<PointAir>) => { const { columns, humidity } = await air, z = await ground; return columns.map((c, i) => overGround(c, z, humidity[i])); };
      try {
        parts.push({ times, columns: await over(fetchCloudPointApi(run, times, p.lat, p.lon, cachedFetch(run.referenceTime))) });
      } catch (err) {
        failed = err;
        console.warn('clouds at the pin: point service', seg.model, failureReason(err));
        const until = Date.now() + 48 * 3_600_000;
        const few = times.filter((t) => t.getUTCHours() % 3 === 0 && t.getTime() <= until);
        if (!few.length) continue;
        try { parts.push({ times: few, columns: await over(fetchCloudPointFiles(run, few, p.lat, p.lon)) }); } catch (e) { failed = e; }
      }
      if (mine !== pinSeq) return;
      const times2 = parts.flatMap((x) => x.times);
      setCloudState({
        air: parts.length ? {
          times: times2, columns: parts.flatMap((x) => x.columns),
          stepHours: times2.map((t, i) => Math.min(6, Math.max(1, Math.round(((times2[i + 1] ?? t).getTime() - t.getTime()) / 3_600_000)))),
        } : null,
      });
      opts.onData();
    }
    if (mine !== pinSeq) return;
    if (!parts.length) { pinKey = ''; setCloudState({ air: null, problem: `The clouds did not come (${failureReason(failed)})` }); }
    document.body.dataset.cloudsPin = parts.length ? 'ready' : 'error';
    opts.onData();
  }

  let sliceKey = '';
  let sliceGround: { place: string; heights: number[] | null } = { place: '', heights: null };
  /**
   * The air the map reads for the same step, when it reaches along the whole line as finely as the model has it: the
   * side view then needs no reading of its own, and changes together with the map.
   */
  function airOfMap(src: NonNullable<ReturnType<typeof source>>, line: Box): { key: string; air: () => Promise<AirBox> } | null {
    const onMap = cursor ? source(opts.timeline(), opts.mapTime(cursor)) : null;
    if (!onMap || onMap.run !== src.run || onMap.step.getTime() !== src.step.getTime()) return null;
    const box = boxInView(), { gridKm } = MODELS[src.model], { ny } = cells(box, gridKm);
    if (line[0] < box[0] || line[1] < box[1] || line[2] > box[2] || line[3] > box[3]) return null;
    if (((box[3] - box[1]) * 111.32) / ny > gridKm * 1.25) return null;
    const key = volumeKey(src, box);
    return { key, air: () => load(src, box, key).then((h) => h.air) };
  }

  /**
   * The slice through the pin at the cursor's hour, in the direction picked: the air along the line, and the ground
   * under it. During a drag, only from air that is already here.
   */
  async function loadSlice(moving = false) {
    const p = opts.pin();
    const src = cursor && online() ? source(opts.pinTimeline(), opts.mapTime(cursor)) : null;
    if (!p || !src || !cloudVariables(src.run).length) return;
    const side = opts.side();
    const place = `${p.lat.toFixed(4)},${p.lon.toFixed(4)},${side}`;
    const key = `${place}|${src.run.model}@${src.run.referenceTime.toISOString()}|${src.step.toISOString()}`;
    if (key === sliceKey) return;
    const places = sidePlaces(p, side, HALF_KM, SLICE_CELLS);
    const box = boxAround(places);
    const onMap = airOfMap(src, box);
    if (moving && !(onMap && held.has(onMap.key))) return;
    sliceKey = key;
    const before = cloudState().slice;
    if (before) setCloudState({ slice: { ...before, waiting: true } });
    // A line along a row or a column of the map needs one cell across; a slanting one needs the square round it.
    const nx = side === 'ns' ? 1 : SLICE_CELLS, ny = side === 'ew' ? 1 : SLICE_CELLS;
    try {
      const air = await (onMap?.air() ?? airOver(src.run, src.step, box, nx, ny, false));
      if (key !== sliceKey) return;
      const same = sliceGround.place === place ? sliceGround.heights : null;
      setCloudState({ slice: { side, time: src.step, halfKm: HALF_KM, columns: columnsAlong(air, places), ground: same } });
      opts.onData();
      if (same) return;
      const m = await elevationMosaic(box, 10);
      const pixel = (v: number, from: number, to: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(((v - from) / (to - from)) * size)));
      const heights = sidePlaces(p, side, HALF_KM, GROUND_POINTS).map((g) =>
        Math.max(0, m.data[pixel(mercY(g.lat), m.merc[1], m.merc[3], m.height) * m.width + pixel(mercX(g.lon), m.merc[0], m.merc[2], m.width)]!));
      if (key !== sliceKey) return;
      sliceGround = { place, heights };
      const s = cloudState().slice;
      if (s) { setCloudState({ slice: { ...s, ground: heights } }); opts.onData(); }
    } catch (err) {
      if (key === sliceKey) { sliceKey = ''; setCloudState({ slice: null }); opts.onData(); }
      console.warn('no side view of the clouds', failureReason(err));
    }
  }

  function syncPin() {
    const p = opts.pin();
    const old = cloudState().pin;
    if (old && p && (old.lat !== p.lat || old.lon !== p.lon)) setCloudState({ slice: null });
    setCloudState({ pin: p });
  }

  return {
    /** Under the labels, over everything the map draws. */
    addLayers(beforeId: string | undefined) {
      map.addLayer(layer, beforeId);
      map.addSource(LABELS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: LABELS, type: 'symbol', source: LABELS,
        layout: {
          'text-field': ['format', ['get', 'name'], { 'font-scale': 1 }, '\n', {}, ['get', 'note'], { 'font-scale': 0.88 }],
          'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': colorToken('ink', opts.theme()), 'text-halo-color': colorToken('map-ground', opts.theme()), 'text-halo-width': 2 },
      });
      map.on('moveend', () => { if (drawn) look(); });
    },
    recolour(t: Theme) {
      if (!map.getLayer(LABELS)) return;
      map.setPaintProperty(LABELS, 'text-color', colorToken('ink', t));
      map.setPaintProperty(LABELS, 'text-halo-color', colorToken('map-ground', t));
    },
    /** Called with every fill update: whether clouds are drawn, whether their layer is the one shown, and the time. Settles once that time is drawn. */
    async update(isDrawn: boolean, isActive: boolean, t: Date | null, moving = false): Promise<void> {
      drawn = isDrawn;
      active = isActive;
      cursor = t;
      layer.setVisible(drawn);
      setCloudState({ cursor: t });
      syncPin();
      if (!drawn) { opts.waiting(null); if (shown) { ++seq; shown = null; layer.setVolume(null); names([]); document.body.dataset.clouds = ''; } return; }
      if (!active) names([]);
      const onMap = showMap(moving);
      if (active && !moving) void loadPin();
      await Promise.all([onMap, active ? loadSlice(moving) : undefined]);
    },
    readAhead,
    /** Called with every readout: the time, and the pin's height once it is known. */
    setCursor(t: Date | null) { cursor = t; setCloudState({ cursor: t }); syncPin(); },
    /** Another direction for the side view: the old picture stays until the new one is here. */
    sideChanged() { if (active) void loadSlice(); },
    pinMoved() { syncPin(); if (active) { void loadPin(); void loadSlice(); } },
    /** Solid clouds, or see-through. */
    setThrough(on: boolean) { layer.setSolid(!on); if (drawn) look(); document.body.dataset.cloudsThrough = String(on); },
    /** For the browser tests: pictures made (none while nothing changes). */
    pictures: () => layer.pictures,
  };
}
