// The Air quality layer's map wiring: the PM2.5 fill for the hour under the
// cursor (ECCC's RAQDPS, or CAMS global from the source button), the pin's
// hourly series, the nearest station's AQHI as ECCC issues it, and BC
// Wildfire Service's fires (app/air/fires.ts). It hands what it holds to the
// layer through core/air/state; the layer never sees a provider.
//
// The layer's hours are its source's own (ECCC: two days back through the
// earlier runs it keeps, to 72 h ahead; CAMS: two days back to about 4½
// days ahead), so the one cursor steps through them while it is shown.
//
// Each source is asked only inside its declared area (globe task 10): ECCC's
// smoke forecast where Canada and the US are on screen, the AQHI for pins in
// Canada, the US index (AQI) for pins in the US, BC Wildfire's fires where British Columbia is on screen.
//
// Auto (Kaden, Dec 5, "model borders"): RAQDPS where the app reads it (its
// area, within the box the fill is read in), CAMS global beyond, each pixel
// purely one of them, with a labelled line where they meet; the pin reads
// the source at the pin. A source picked by hand: only that one, grey where
// it does not reach, and the same line saying where it ends.
//
// Online only. Asked politely: one question at a time per kind, the map's
// box snapped to whole degrees and kept in memory, ECCC's hours asked again
// every 10 minutes, the AQHI every 15, the fires every 30.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { onScreen } from '../map/on-screen';
import { TypedRateLayer } from '../../render/grid-gl/typed-rate-layer';
import { airDrawField, airRenderStyle } from '../../layers/air-quality';
import { airState, setAirState, type AirSource } from '../../core/air/state';
import type { GridField, PointSeries } from '../../core/vocabulary';
import { formatRunAge, runAgeHours } from '../../core/time/run-age';
import { formatWhen } from '../../core/units/format';
import * as raqdps from '../../adapters/eccc-geomet/raqdps';
import * as cams from '../../adapters/openmeteo-air/cams';
import * as aqhi from '../../adapters/eccc-aqhi/aqhi';
import * as aqi from '../../adapters/airnow-aqi/aqi';
import { areaContains, boxOfBounds, coverage, touches, type Box, type Ring } from '../../core/sources/area';
import { borderLines, hasGap, holds, mercX, mercY, onlySource, sourceMask, type Chooser } from '../../core/sources/plan';
import { clearBorder, setBorder } from '../map/source-border';
import { source as firesSource } from '../../adapters/bc-wildfire/fires';
import { failureReason, fetchKept } from '../data/kept-fetch';
import { savedOnlyActive } from '../data/connection';
import type { SourceRow } from '../shell/model-menu';
import type { Theme } from '../theme/tokens';
import { setupFires } from './fires';

export type AirSourceId = 'eccc' | 'cams';

export interface AirOptions {
  theme(): Theme;
  settings(): Record<string, string | boolean>;
  /** The source chosen in the source menu (remembered by the app). */
  sourceId(): string;
  pin(): { lat: number; lon: number } | null;
  /** The source's hours changed: the cursor should step through them again. */
  onSteps(): void;
  /** New values: the readout, chart and details redraw. */
  onData(): void;
}

/**
 * Where RAQDPS has values, as far as a plain box can say (its whole grid read on Dec 30, 2026). Its southern edge is
 * curved: the south tips of Texas and Florida, and Hawaii, are left to CAMS. Until then it was read around BC only.
 */
const LIMIT: [number, number, number, number] = [-168, 27.2, -50, 78];
const TIMES_TTL = 10 * 60_000;
const AQHI_TTL = 15 * 60_000;

/** Where the app reads RAQDPS for the map: its area, inside the box the fill is read in. */
const ecccAt = (lon: number, lat: number) => lon >= LIMIT[0] && lon <= LIMIT[2] && lat >= LIMIT[1] && lat <= LIMIT[3] && holds(raqdps.source.area, lon, lat);
const LIMIT_RING: Ring = [[LIMIT[0], LIMIT[1]], [LIMIT[2], LIMIT[1]], [LIMIT[2], LIMIT[3]], [LIMIT[0], LIMIT[3]], [LIMIT[0], LIMIT[1]]];
const LABEL: Record<AirSourceId, string> = { eccc: 'RAQDPS 10 km', cams: 'CAMS 40 km' };

const sourceFor = (id: AirSourceId, smoke: boolean): AirSource => (id === 'cams'
  ? { id: 'cams', label: 'CAMS global via Open-Meteo', short: 'CAMS', gridKm: 40, variable: 'pm2_5', model: 'CAMS global' }
  : { id: 'eccc', label: 'ECCC RAQDPS (FireWork)', short: 'ECCC', gridKm: 10, variable: smoke ? 'pm2_5_smoke' : 'pm2_5', model: 'ECCC RAQDPS' });

export function setupAir(map: MapLibreMap, opts: AirOptions) {
  const fill = new TypedRateLayer('air-grid', airRenderStyle());
  let active = false;
  let cursor: Date | null = null;
  let steps: Date[] = [];
  let stepsKey = '';
  let failure: string | null = null;

  const online = () => navigator.onLine && !savedOnlyActive();
  /** Auto, or the source picked by hand. */
  const auto = () => opts.sourceId() !== 'cams' && opts.sourceId() !== 'eccc';
  /** Whether ECCC's smoke forecast reaches the screen at all. */
  const ecccReaches = () => touches(raqdps.source.area, boxOfBounds(onScreen(map))) && !!raqdps.boxFor(viewBox(), LIMIT);
  /** The source whose hours the cursor steps through: the one picked, or with Auto RAQDPS wherever it reaches the screen. */
  const chosen = (): AirSourceId => (opts.sourceId() === 'cams' || (auto() && !ecccReaches()) ? 'cams' : 'eccc');
  /** The source read at a place: Auto picks the one there. */
  const sourceAt = (lon: number, lat: number): AirSourceId => (auto() ? (ecccAt(lon, lat) ? 'eccc' : 'cams') : chosen());
  const src = () => sourceFor(chosen(), opts.settings().shown !== 'all');
  const variable = () => src().variable;
  /** ECCC's smoke forecast is asked only where its area reaches the screen; CAMS global reaches everywhere. */
  const ecccHere = () => chosen() !== 'eccc' || ecccReaches();

  const fires = setupFires(map, {
    theme: opts.theme,
    online,
    onData: (list, fetchedAt, kept) => { setAirState({ fires: list && fetchedAt ? { list, fetchedAt, kept } : null }); opts.onData(); },
  });

  // ---- The source's hours -----------------------------------------------------
  const ecccTimes = new Map<string, { at: number; times: raqdps.RaqdpsTimes }>();
  let timesLoading: Promise<void> | null = null;

  function setSteps(next: Date[]) {
    const key = next.length ? `${next[0]!.toISOString()}|${next.length}` : '';
    steps = next;
    if (key !== stepsKey) { stepsKey = key; opts.onSteps(); }
  }

  async function loadTimes(force = false): Promise<void> {
    if (chosen() === 'cams') {
      const block = pinBlock;
      setSteps(cams.stepsFor(block ? { times: block.times, values: block.values.pm2_5 ?? [] } : null, new Date()));
      return;
    }
    if (!ecccHere()) { setSteps([]); return; }
    const layer = raqdps.LAYERS[variable() as raqdps.RaqdpsVariable];
    const had = ecccTimes.get(layer);
    if (had && !force && Date.now() - had.at < TIMES_TTL) { setSteps(raqdps.stepsFor(had.times, new Date())); return; }
    if (!online()) { failure = 'needs a connection'; setSteps([]); return; }
    if (timesLoading) return timesLoading;
    timesLoading = (async () => {
      try {
        const times = await raqdps.fetchTimes(layer);
        ecccTimes.set(layer, { at: Date.now(), times });
        failure = null;
        setAirState({ run: times.runs[times.runs.length - 1] ?? null, fetchedAt: new Date() });
        setSteps(raqdps.stepsFor(times, new Date()));
      } catch (err) {
        console.warn('ECCC air quality hours unavailable', err);
        failure = failureReason(err);
        if (!had) setSteps([]);
      } finally {
        timesLoading = null;
        // The pin waits for the hours (a new setting or source asks for them first).
        if (active) void loadPin();
        opts.onData();
      }
    })();
    return timesLoading;
  }
  const timesNow = () => ecccTimes.get(raqdps.LAYERS[variable() as raqdps.RaqdpsVariable])?.times ?? null;
  /** ECCC's hours for a pin in its area while the cursor steps through CAMS's (Auto, with the view beyond RAQDPS). */
  async function loadEcccTimesFor(s: AirSource): Promise<raqdps.RaqdpsTimes | null> {
    const layer = raqdps.LAYERS[s.variable as raqdps.RaqdpsVariable];
    const had = ecccTimes.get(layer);
    if (had) return had.times;
    try {
      const times = await raqdps.fetchTimes(layer);
      ecccTimes.set(layer, { at: Date.now(), times });
      return times;
    } catch (err) {
      console.warn('ECCC air quality hours unavailable', err);
      return null;
    }
  }
  /** How much of the screen RAQDPS covers where the app reads it (by hand, the top bar says when the view reaches past it). */
  const coverageOf = () => {
    const [w, s, e, n] = boxOfBounds(onScreen(map));
    const inside = w >= LIMIT[0] && e <= LIMIT[2] && s >= LIMIT[1] && n <= LIMIT[3];
    return inside ? coverage(raqdps.source.area, [w, s, e, n]) : 0;
  };

  // ---- The map fill -------------------------------------------------------------
  const fields = new Map<string, Promise<GridField | null>>();
  const camsBlocks = new Map<string, Promise<cams.CamsBlock | null>>();
  let fillSeq = 0;

  const remember = <T>(m: Map<string, T>, key: string, make: () => T, max = 48): T => {
    const hit = m.get(key);
    if (hit) return hit;
    const v = make();
    m.set(key, v);
    if (m.size > max) m.delete(m.keys().next().value!);
    return v;
  };

  function viewBox(margin = 0.25): [number, number, number, number] {
    const b = onScreen(map);
    const px = (b.getEast() - b.getWest()) * margin, py = (b.getNorth() - b.getSouth()) * margin;
    return [b.getWest() - px, b.getSouth() - py, b.getEast() + px, b.getNorth() + py];
  }

  function ecccField(t: Date): Promise<GridField | null> | null {
    if (!ecccHere()) return null;
    const times = timesNow();
    const run = times ? raqdps.runFor(times, t) : null;
    const box = raqdps.boxFor(viewBox(), LIMIT);
    if (!run || !box) return null;
    const v = variable() as raqdps.RaqdpsVariable;
    const key = `${v}|${run.toISOString()}|${t.toISOString()}|${box.key}`;
    return remember(fields, key, () => raqdps.fetchField(v, box, t, run).catch((err) => { fields.delete(key); console.warn('no smoke field', err); return null; }));
  }

  function camsBlockFor(box: [number, number, number, number]): { key: string; block: Promise<cams.CamsBlock | null> } | null {
    const g = cams.gridFor(box);
    if (!g) return null;
    const { from, to } = cams.dateRange(new Date());
    const key = `${g.key}|${from.toISOString().slice(0, 10)}`;
    return {
      key,
      block: remember(camsBlocks, key, () => fetch(cams.gridUrl(g, from, to), { signal: AbortSignal.timeout(30_000) })
        .then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return cams.parseGrid(await r.json(), g); })
        .catch((err) => { camsBlocks.delete(key); console.warn('no CAMS grid', err); return null; }), 8),
    };
  }

  /** Which source draws each part of the view now: Auto, RAQDPS then CAMS; by hand, only the one picked. */
  const viewChooser = (): Chooser => {
    if (auto()) return (lon, lat) => (ecccAt(lon, lat) ? 'eccc' : 'cams');
    const id = chosen();
    return id === 'cams' ? () => 'cams' : (lon, lat) => (ecccAt(lon, lat) ? 'eccc' : null);
  };

  /** The labelled line where the source changes on screen (or where the one picked ends). */
  function showBorder(choose: Chooser, box: Box) {
    if (!active) return;
    const rings = [...raqdps.source.area.rings, LIMIT_RING];
    const pieces = borderLines(rings, choose, box, Math.max(1e-3, (box[2] - box[0]) / 240));
    if (!pieces.length) { clearBorder(map); return; }
    // CAMS has no smoke-only value: with "smoke" shown, its side says it is all PM2.5.
    const smoke = opts.settings().shown !== 'all';
    setBorder(map, pieces, (id, other) => (id === 'cams' && smoke ? `${LABEL.cams} · all PM2.5` : id ? LABEL[id as AirSourceId] : other === 'eccc' ? 'RAQDPS ends here' : null));
  }

  async function showFill(t: Date, moving: boolean) {
    const mine = ++fillSeq;
    if (!online()) { fill.setFields([]); setAirState({ view: [] }); clearBorder(map); return; }
    if (moving) return;
    const box = viewBox();
    const merc: [number, number, number, number] = [mercX(box[0]), mercY(box[3]), mercX(box[2]), mercY(box[1])];
    const choose = viewChooser();
    const across = 160;
    const mask = sourceMask(merc, across, Math.max(32, Math.min(512, Math.round((across * (merc[3] - merc[1])) / Math.max(1e-9, merc[2] - merc[0])))), choose);
    const single = onlySource(mask) !== null && !hasGap(mask);
    const parts: { id: AirSourceId; field: GridField; gridKey: string }[] = [];
    for (const id of mask.ids as AirSourceId[]) {
      if (id === 'cams') {
        const got = camsBlockFor(viewBox(0.15));
        const block = got ? await got.block : null;
        if (mine !== fillSeq) return;
        const i = block ? block.times.findIndex((x) => x.getTime() === t.getTime()) : -1;
        const field = block && i >= 0 ? cams.fieldAt(block, i) : null;
        if (field) parts.push({ id, field, gridKey: got!.key });
      } else {
        const p = ecccField(t);
        const field = p ? await p : null;
        if (mine !== fillSeq) return;
        if (field) parts.push({ id, field, gridKey: `${field.bbox.join(',')}@${field.nx}` });
        // The next hour ahead of time, so playing and scrubbing stay smooth.
        const next = steps[steps.findIndex((s) => s.getTime() === t.getTime()) + 1];
        if (next) void ecccField(next);
      }
    }
    if (!active) return;
    fill.setFields(parts.map(({ id, field, gridKey }) => {
      const d = airDrawField(field, `${gridKey}|${id}`);
      return single ? d : { ...d, maskIndex: mask.ids.indexOf(id) };
    }), single ? null : mask);
    showBorder(choose, box);
    document.body.dataset.airFill = parts.length ? 'ready' : 'none';
    document.body.dataset.airSources = parts.map((x) => x.id).join(',');
    // In view: the cells on screen, each from the source that draws it.
    const b = onScreen(map);
    const cells: { lon: number; lat: number; value: number }[] = [];
    for (const { id, field } of parts) {
      const v = field.values.pm2_5_smoke ?? field.values.pm2_5;
      for (let j = 0; j < field.ny; j++) {
        const lat = field.bbox[1] + ((j + 0.5) / field.ny) * (field.bbox[3] - field.bbox[1]);
        if (lat < b.getSouth() || lat > b.getNorth()) continue;
        for (let i = 0; i < field.nx; i++) {
          const lon = field.bbox[0] + ((i + 0.5) / field.nx) * (field.bbox[2] - field.bbox[0]);
          const x = v?.[j * field.nx + i];
          if (lon >= b.getWest() && lon <= b.getEast() && x !== undefined && Number.isFinite(x) && (single || choose(lon, lat) === id)) cells.push({ lon, lat, value: x });
        }
      }
    }
    setAirState({ view: cells });
    opts.onData();
  }

  // ---- The pin --------------------------------------------------------------------
  let pinKey = '';
  let pinBlock: { times: Date[]; values: PointSeries['values'] } | null = null;
  let pinSeq = 0;

  async function loadPin(force = false) {
    const p = opts.pin();
    if (!p) return;
    const s = sourceFor(sourceAt(p.lon, p.lat), opts.settings().shown !== 'all');
    setAirState({ source: s });
    if (s.id === 'eccc' && !areaContains(raqdps.source.area, p.lon, p.lat)) { pinKey = ''; setAirState({ series: null, problem: 'Outside RAQDPS · it covers Canada and the US' }); opts.onData(); return; }
    if (!online()) { setAirState({ series: null, problem: 'Air quality needs a connection' }); return; }
    const times = s.id === 'eccc' ? timesNow() ?? (await loadEcccTimesFor(s)) : null;
    if (s.id === 'eccc' && !times) return;
    const key = `${s.id}|${s.variable}|${times?.runs.at(-1)?.toISOString() ?? new Date().toISOString().slice(0, 13)}|${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
    if (key === pinKey && !force) return;
    pinKey = key;
    const mine = ++pinSeq;
    setAirState({ series: null, problem: null });
    opts.onData();
    try {
      let series: PointSeries;
      if (s.id === 'eccc') {
        series = await raqdps.fetchPointSeries(s.variable as raqdps.RaqdpsVariable, times!, steps.length && chosen() === 'eccc' ? steps : raqdps.stepsFor(times!, new Date()), p.lat, p.lon, fetch, 6);
      } else {
        const { from, to } = cams.dateRange(new Date());
        const res = await fetch(cams.pointUrl(p.lat, p.lon, from, to), { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        series = cams.parsePoint(await res.json(), p.lat, p.lon);
        pinBlock = { times: series.times, values: series.values };
        setAirState({ fetchedAt: new Date() });
        void loadTimes();
      }
      if (mine !== pinSeq) return;
      setAirState({ series, problem: series.times.length ? null : 'No values at the pin' });
      document.body.dataset.airSeries = 'ready';
    } catch (err) {
      if (mine !== pinSeq) return;
      pinKey = '';
      console.warn('no air quality at the pin', err);
      setAirState({ series: null, problem: `${s.short} did not answer (${failureReason(err)})` });
      document.body.dataset.airSeries = 'error';
    }
    opts.onData();
  }

  // ---- AQHI, as issued ---------------------------------------------------------------
  let aqhiKey = '';
  let aqhiAt = 0;
  const aqhiHere = (p: { lat: number; lon: number }) => areaContains(aqhi.source.area, p.lon, p.lat);
  async function loadAqhi() {
    const p = opts.pin();
    if (!p) return;
    void loadAqi(p);
    // ECCC issues the AQHI for Canada: elsewhere it is not asked.
    if (!aqhiHere(p)) { aqhiKey = ''; setAirState({ aqhi: 'outside' }); document.body.dataset.airAqhi = 'outside'; opts.onData(); return; }
    const key = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
    if (key === aqhiKey && Date.now() - aqhiAt < AQHI_TTL) return;
    aqhiKey = key;
    aqhiAt = Date.now();
    try {
      if (!online()) throw new Error('offline');
      const obs = await fetchKept(aqhi.observationsUrl(p.lat, p.lon), 'aqhi-observations');
      const near = aqhi.parseObservations(obs.json, p.lat, p.lon);
      const first = near[0] ?? null;
      let forecast = null;
      if (first) {
        const fc = await fetchKept(aqhi.forecastsUrl(first.stationId), 'aqhi-forecast').catch(() => null);
        forecast = fc ? aqhi.parseForecast(fc.json, first) : null;
      }
      if (key !== aqhiKey) return;
      setAirState({ aqhi: { observed: first, forecast, fetchedAt: obs.fetchedAt, link: aqhi.PUBLIC_PAGE } });
    } catch (err) {
      console.warn('no AQHI', err);
      aqhiAt = 0;
      setAirState({ aqhi: 'error' });
    }
    document.body.dataset.airAqhi = 'ready';
    opts.onData();
  }

  /** The US index: one small file for the whole country (the station helper's), the nearest reporting area read from it. */
  let aqiFile: { at: number; json: Promise<unknown> } | null = null;
  async function loadAqi(p: { lat: number; lon: number }) {
    if (!areaContains(aqi.source.area, p.lon, p.lat)) { setAirState({ aqi: 'outside' }); return; }
    if (!aqiFile || Date.now() - aqiFile.at > AQHI_TTL) {
      if (!aqiFile) setAirState({ aqi: null });
      aqiFile = { at: Date.now(), json: online() ? fetchKept(aqi.source.baseUrl, 'us-aqi').then((r) => r.json) : Promise.reject(new Error('offline')) };
    }
    try {
      const near = aqi.nearestArea(await aqiFile.json, p.lat, p.lon), now = opts.pin();
      if (!now || now.lat !== p.lat || now.lon !== p.lon) return;
      setAirState({ aqi: near ?? 'none' });
    } catch (err) {
      console.warn('no US air quality index', err);
      aqiFile = null;
      setAirState({ aqi: 'error' });
    }
    opts.onData();
  }

  // ---- The layer on screen ------------------------------------------------------------
  function sync() {
    const s = opts.settings();
    const p = opts.pin();
    fires.update(active && s.fires !== false, s.perimeters !== false, cursor, touches(firesSource.area, boxOfBounds(onScreen(map))));
    setAirState({ firesShown: s.fires !== false, firesCovered: !p || areaContains(firesSource.area, p.lon, p.lat) });
  }

  let hereWas = true;
  /** Called with every fill update: the layer is on screen (or not), at this cursor time. Settles once that time is drawn. */
  async function update(isActive: boolean, t: Date | null, moving = false): Promise<void> {
    const was = active;
    active = isActive;
    cursor = t;
    // The screen crossed the edge of ECCC's area: the old fill goes, the top bar's line and the pin follow.
    const here = ecccHere();
    if (active && here !== hereWas) { hereWas = here; fill.setFields([]); pinKey = ''; opts.onData(); }
    const p = opts.pin();
    setAirState({ source: p ? sourceFor(sourceAt(p.lon, p.lat), opts.settings().shown !== 'all') : src(), cursor: t, pin: p ? { lat: p.lat, lon: p.lon } : null });
    sync();
    if (!active) {
      if (was) { fill.setFields([]); ++fillSeq; }
      return;
    }
    void loadTimes();
    if (!moving) { void loadPin(); void loadAqhi(); }
    if (t) await showFill(t, moving);
  }

  return {
    addLayers(fillBefore?: string, marksBefore?: string) {
      map.addLayer(fill, fillBefore);
      fires.addLayers(marksBefore);
    },
    update,
    /** The source's hours, for the cursor (empty until known). */
    steps: () => steps,
    /** True when the chosen source's area does not reach the screen: it has no hours here, the cursor steps through the forecast's. */
    outside: () => !ecccHere(),
    /** The time line's cursor time moved without a fill update (the readout reads it). */
    setCursor(t: Date | null) { cursor = t; setAirState({ cursor: t }); },
    pinMoved() { if (active) { void loadPin(); void loadAqhi(); } },
    /** The Summary shows the AQHI and no smoke values, which are a question to ECCC for each hour. */
    forSummary: () => loadAqhi(),
    tapped: (point: { x: number; y: number }) => fires.tapped(point),
    recolour: (t: Theme) => fires.recolour(t),
    /** A setting or the source changed: the hours, the fill and the pin follow. */
    changed() {
      pinKey = '';
      pinBlock = null;
      fill.setFields([]);
      setAirState({ source: src(), series: null, problem: null, view: [], run: null, fetchedAt: null });
      if (active) { void loadTimes(); void loadPin(); }
      sync();
    },
    short: () => (auto() ? 'Auto' : src().short),
    /** The top bar's line: the run and its age, or why there is none. */
    ageLine(): { text: string; stale: boolean } {
      const s = src();
      if (!online()) return { text: 'Air quality needs a connection', stale: true };
      if (s.id === 'eccc' && !ecccHere()) return { text: 'RAQDPS covers Canada and the US', stale: false };
      // Where the sources are on screen (Dec 5): both named at Auto's line, or where RAQDPS picked by hand ends.
      const ids = document.body.dataset.airSources?.split(',').filter(Boolean) ?? [];
      const where = auto() && ids.length > 1 ? ' · RAQDPS · CAMS beyond the line' : !auto() && s.id === 'eccc' && coverageOf() < 0.995 ? ' · this view reaches outside RAQDPS' : '';
      if (s.id === 'eccc') {
        const run = timesNow()?.runs.at(-1);
        if (!run) return failure ? { text: `ECCC did not answer (${failure}) · tap to retry`, stale: true } : { text: 'Finding ECCC’s air quality runs…', stale: false };
        return { text: formatRunAge(run, new Date()) + where, stale: runAgeHours(run, new Date()) >= 24 };
      }
      const at = airState().fetchedAt;
      return { text: at ? `Fetched ${formatWhen(at, new Date())}` : 'Asking Open-Meteo…', stale: false };
    },
    needsRetry: () => (src().id === 'eccc' && !timesNow()) || fires.failure !== null,
    retry() { void loadTimes(true); pinKey = ''; void loadPin(true); fires.retry(); },
    /** The source menu's rows. */
    sourceRows(): SourceRow[] {
      const run = ecccTimes.get(raqdps.LAYERS.pm2_5_smoke)?.times.runs.at(-1) ?? ecccTimes.get(raqdps.LAYERS.pm2_5)?.times.runs.at(-1);
      return [
        { id: 'eccc', label: 'ECCC RAQDPS (FireWork)', detail: 'Smoke forecast · 10 km · 72 h', age: run ? formatRunAge(run, new Date()).replace(' · ', ', ') : 'online', current: !auto() && chosen() === 'eccc', elsewhere: !ecccReaches() },
        { id: 'cams', label: 'CAMS global', detail: 'All PM2.5 · 40 km · via Open-Meteo', age: 'online', current: !auto() && chosen() === 'cams', elsewhere: false },
      ];
    },
  };
}
