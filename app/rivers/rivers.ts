// The Rivers layer's wiring: the gauges that come with the app, their readings
// and forecasts, the rivers on the map, and the river at the pin. It hands
// what it holds to the layer through core/rivers/state; the layer never sees a
// provider. Asked only while the layer, or the gauges' switch, is on.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { fetchForecast, fetchPast, fetchYear } from '../../adapters/bc-river-forecast/forecast';
import { fetchGauge, fetchProvince, type FlowReading } from '../../adapters/eccc-hydrometric/flows';
import { fetchBasin } from '../../adapters/openmeteo-api/basin';
import { fetchGauges } from '../../adapters/river-lines/lines';
import { HOUR, joinLine, type DailyFlow, type FlowForecast, type Readings } from '../../core/rivers/gauges';
import { companions } from '../../core/rivers/network';
import { riversState, setRiversState } from '../../core/rivers/state';
import { distanceKm } from '../../core/stations/stations';
import { formatMinutesAgo } from '../../core/units/format';
import { changesNow, placesNow } from '../../layers/rivers';
import { savedOnlyActive } from '../data/connection';
import { closePanel, openPanel } from '../shell/panel';
import type { Theme } from '../theme/tokens';
import { gaugeWindow, STALE_GAUGE } from './gauge-panel';
import { setupGaugeMarks } from './gauge-marks';
import { setupLines } from './lines';
import { riverNear, riverPoint } from './river-tiles';

export interface RiversOptions {
  settings(): Record<string, string | boolean>;
  pin(): { lat: number; lon: number } | null;
  /** The map options' switch: gauges over the other layers. */
  gaugesOn: boolean;
  /** New values at the pin: the readout, chart and details redraw. */
  onData(): void;
  /** The hours the time line has changed. */
  onSteps(): void;
  /** Put the pin on a gauge and show the layer. */
  pick(p: { lng: number; lat: number; name: string }): void;
}

/** How far back the time line goes (hours). */
const BACK = 72;
/** A pin this near a gauge (km) stands at it: on its river, which drains about the same land, or right beside it. */
const AT_GAUGE = 1.5, BESIDE_GAUGE = 0.3, SAME_RIVER = 1.6;
/** Readings are asked for again after this long, forecasts and the past three days less often. */
const LIVE_AGAIN = 10 * 60_000, COPY_AGAIN = 30 * 60_000, GAUGE_AGAIN = 5 * 60_000, BASIN_AGAIN = 60 * 60_000, YEAR_AGAIN = 6 * 60 * 60_000;
/** Gauges this near the pin (km) tell of its river: their provinces are read. */
const PIN_KM = 160;
/** Colours follow the time bar at most this often (ms). */
const COLOUR_MS = 60;

/** Asked for once while fresh; the last good answer stays when a later one fails. */
function keeper<T>(again: number) {
  const held = new Map<string, { at: number; value: T | null; asking: Promise<T | null> | null }>();
  return async (key: string, ask: () => Promise<T>): Promise<T | null> => {
    const e = held.get(key) ?? { at: -Infinity, value: null, asking: null };
    held.set(key, e);
    if (Date.now() - e.at < again) return e.value;
    e.asking ??= ask().then((v) => { e.value = v; e.at = Date.now(); return v; }, (err) => { console.warn(`rivers: ${key} unavailable`, err); return e.value; }).finally(() => { e.asking = null; });
    return e.asking;
  };
}

export function setupRivers(map: MapLibreMap, opts: RiversOptions) {
  const lines = setupLines(map);
  const marks = setupGaugeMarks(map, { open: openGauge, pinned: () => (active ? riversState().pin?.gauge ?? null : null), pin: opts.pin });
  let active = false, gaugesOn = opts.gaugesOn, cursor = Date.now(), added = false, filesFailed = false;
  const shown = (): 'level' | 'change' => (opts.settings().shown === 'change' ? 'change' : 'level');
  const online = () => navigator.onLine && !savedOnlyActive(), wanted = () => active || gaugesOn;

  const askProvince = keeper<Map<string, FlowReading[]>>(LIVE_AGAIN), askPast = keeper<Map<string, Readings>>(COPY_AGAIN), askForecast = keeper<Map<string, FlowForecast>>(COPY_AGAIN), askGauge = keeper<FlowReading[]>(GAUGE_AGAIN), askBasin = keeper<Awaited<ReturnType<typeof fetchBasin>>>(BASIN_AGAIN), askYear = keeper<DailyFlow>(YEAR_AGAIN);
  const past = new Map<string, Map<string, Readings>>();
  let forecast: Map<string, FlowForecast> | null = null;
  const live = new Map<string, FlowReading[]>();

  // ---- the files that come with the app
  let files: Promise<void> | null = null;
  const loadFiles = (): Promise<void> => (files ??= fetchGauges(import.meta.env.BASE_URL).then((gauges) => { filesFailed = false; setRiversState({ gauges, near: companions(gauges) }); })
    .catch((err) => { console.warn('river gauges unavailable', err); files = null; filesFailed = true; setRiversState({ problem: 'The list of river gauges did not load', waiting: false }); }));

  // ---- readings and forecasts, joined hour by hour
  function join(): void {
    const { gauges } = riversState(), last = Math.round(Date.now() / HOUR), from = last - BACK;
    setRiversState({
      lines: gauges.map((g) => {
        const had = past.get(g.prov ?? '')?.get(g.id), n = last - from + 1;
        const r: Readings = { from, level: Array.from({ length: n }, (_, i) => had?.level[from + i - had.from] ?? null), flow: Array.from({ length: n }, (_, i) => had?.flow[from + i - had.from] ?? null) };
        // Newer than the copy: each hour takes the reading nearest to it, the last one the newest there is.
        const off = new Map<number, number>();
        for (const x of live.get(g.id) ?? []) {
          const i = Math.round(x.t / HOUR) - from, far = Math.abs(x.t / HOUR - from - i);
          if (i < 0 || i >= n || far > (off.get(i) ?? 1)) continue;
          off.set(i, far);
          r.level[i] = x.level ?? r.level[i]!; r.flow[i] = x.flow ?? r.flow[i]!;
        }
        return joinLine(g, from, r, forecast?.get(g.id) ?? null);
      }),
    });
    const g = pinned();
    setRiversState({ read: g ? live.get(g.id)?.at(-1)?.t ?? null : null });
  }
  const pinned = () => { const { pin, gauges } = riversState(); return pin?.gauge != null ? gauges[pin.gauge] ?? null : null; };
  function redraw(): void { join(); draw(true); if (active) { opts.onSteps(); opts.onData(); } }

  /** The provinces whose gauges are on the map now, or near the pin. */
  function provinces(): string[] {
    const b = map.getBounds(), p = opts.pin(), out = new Set<string>();
    for (const g of riversState().gauges) {
      if (!g.prov || out.has(g.prov)) continue;
      if ((g.lon > b.getWest() && g.lon < b.getEast() && g.lat > b.getSouth() && g.lat < b.getNorth()) || (active && p && distanceKm(g, p) < PIN_KM)) out.add(g.prov);
    }
    return [...out].sort();
  }
  let loading: Promise<void> | null = null, loaded = '';
  function load(): Promise<void> {
    loading ??= loadNow().finally(() => { loading = null; askMore(); });
    return loading;
  }
  /** Asks for the provinces that have come on the map since. */
  function askMore(): void { if (wanted() && !loading && loaded && online() && provinces().some((p) => !loaded.includes(p))) void load(); }
  async function loadNow(): Promise<void> {
    await loadFiles();
    if (!riversState().gauges.length || !wanted()) return;
    if (!online()) { setRiversState({ waiting: false, problem: 'River readings need a connection' }); redraw(); return; }
    // Each redraws as it comes: the colours of now first, then the days before and after.
    const here = provinces();
    loaded = here.join() || '-';
    const parts = await Promise.all([
      Promise.all(here.map((prov) => askProvince(`readings ${prov}`, () => fetchProvince(prov, new Date())).then((got) => { if (got) { for (const [id, list] of got) if ((live.get(id)?.at(-1)?.t ?? 0) < list.at(-1)!.t) live.set(id, [...(live.get(id) ?? []).filter((r) => r.t < list[0]!.t), ...list]); redraw(); } return !!got; }))),
      Promise.all(here.map((prov) => askPast(`past days ${prov}`, () => fetchPast(prov)).then((got) => { if (got && got !== past.get(prov)) { past.set(prov, got); redraw(); } return !!got; }))),
      askForecast('forecast', fetchForecast).then((got) => { if (got && got !== forecast) { forecast = got; redraw(); } return !!got; }),
    ]);
    const missing = [here.some((_, i) => !parts[0][i] && !parts[1][i]) && 'readings', !parts[2] && 'forecast'].filter(Boolean);
    setRiversState({ waiting: false, problem: missing.length ? `The rivers’ ${missing.join(' and ')} did not come` : null });
    document.body.dataset.rivers = missing.length ? 'part' : 'ready';
    if (active) opts.onData();
  }

  // ---- the pin
  let pinSeq = 0, pinKey = '';
  async function loadPin(): Promise<void> {
    const p = opts.pin(), mine = ++pinSeq;
    await loadFiles();
    const { gauges } = riversState();
    if (!p || mine !== pinSeq || !gauges.length) return;
    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    if (key !== pinKey) {
      const got = await riverNear(p.lat, p.lon, map.getZoom()).catch((err) => { console.warn('river tiles unavailable', err); return null; });
      const reach = got?.reach ?? null, rapids = got?.rapids ?? [];
      let best = AT_GAUGE, gauge: number | null = null;
      gauges.forEach((g, i) => {
        const km = distanceKm(g, p), same = !!reach && (!g.area || Math.abs(Math.log(g.area / reach.area)) < Math.log(SAME_RIVER));
        if (km < best && (same || km < BESIDE_GAUGE || !got)) { best = km; gauge = i; }
      });
      if (mine !== pinSeq) return;
      pinKey = got ? key : '';
      setRiversState({ pin: { lat: p.lat, lon: p.lon, gauge, reach: gauge === null ? reach : null, rapids, failed: !got } });
      if (riversState().lines.length) join();
      document.body.dataset.riverPin = gauge !== null ? gauges[gauge]!.id : reach ? 'estimate' : 'none';
      draw(true);
      opts.onData();
      askMore();
    }
    const g = pinned();
    if (!g || !online()) return;
    await Promise.all([
      askGauge(g.id, () => fetchGauge(g.id, new Date(Date.now() - BACK * HOUR))).then((got) => { if (got?.length) { live.set(g.id, got); if (mine === pinSeq) redraw(); } }),
      g.basin && askBasin(g.id, () => fetchBasin(g.basin!)).then((got) => { if (got) { setRiversState({ feeds: new Map(riversState().feeds).set(g.id, got) }); if (mine === pinSeq) opts.onData(); } }),
      g.mon && askYear(g.id, () => fetchYear(g.id)).then((got) => { if (got && got !== riversState().years.get(g.id)) { setRiversState({ years: new Map(riversState().years).set(g.id, got) }); if (mine === pinSeq) opts.onData(); } }),
    ]);
  }

  // ---- the map
  let timer = 0;
  function draw(now = false): void {
    if (now) { clearTimeout(timer); timer = 0; drawNow(); return; }
    timer ||= window.setTimeout(() => { timer = 0; drawNow(); }, COLOUR_MS);
  }
  function drawNow(): void {
    if (!added) return;
    lines.show(active);
    if (active && riversState().lines.length) lines.colour(shown() === 'change' ? changesNow(cursor) : placesNow(cursor), shown());
    marks.draw(wanted(), active, cursor);
  }
  map.on('moveend', () => { if (wanted()) { draw(); askMore(); } });

  // ---- a gauge's window
  function openGauge(i: number, el: HTMLElement): void {
    const g = riversState().gauges[i];
    if (!g) return;
    const win = gaugeWindow(g, opts.pin(), new Date(), () => { closePanel(); opts.pick({ lng: g.lon, lat: g.lat, name: g.name }); });
    win.setReadings(live.get(g.id) ?? [], false);
    openPanel({ origin: el, title: g.name, caption: `River gauge${g.spot ? ` · ${g.spot}` : ''}`, body: win.body });
    if (!online()) { win.setFailed(); return; }
    void askGauge(g.id, () => fetchGauge(g.id, new Date(Date.now() - BACK * HOUR))).then((got) => { if (got) win.setReadings(got, true); else win.setFailed(); });
  }

  function start(): void { void load(); if (active) void loadPin(); }
  // Newer readings while it is on screen, and when the signal comes back or goes.
  window.setInterval(() => { if (wanted() && document.visibilityState === 'visible') start(); }, LIVE_AGAIN);
  for (const change of ['online', 'offline']) addEventListener(change, () => { if (wanted()) start(); });

  return {
    addLayers(before: string | undefined, theme: Theme): void { lines.addLayers(before, theme); added = true; if (wanted()) start(); drawNow(); },
    recolour: (theme: Theme) => { if (added) lines.recolour(theme); },
    /** Called with every fill update: the layer is on screen (or not), at this cursor time. */
    update(isActive: boolean, t: Date | null): void {
      const was = active;
      active = isActive;
      if (t) cursor = t.getTime();
      if (!active && !was) return;
      setRiversState({ cursor, shown: shown() });
      if (active && !was) start();
      draw(active !== was);
    },
    setCursor(t: Date | null): void { if (t) cursor = t.getTime(); setRiversState({ cursor, shown: shown() }); if (active) draw(); },
    /** A tap beside a river lands on it; null with no river close enough. */
    snap: (lat: number, lon: number): Promise<{ lat: number; lon: number } | null> => riverPoint(lat, lon, map.getZoom()).catch(() => null),
    pinMoved(): void { if (active) void loadPin(); },
    /** Level or change was picked. */
    changed(): void { setRiversState({ shown: shown() }); draw(true); },
    /** The map options' switch. */
    setGauges(on: boolean): void { gaugesOn = on; if (on) start(); draw(true); },
    redraw(): void { if (wanted()) draw(true); },
    hit: (target: EventTarget | null): boolean => target instanceof Element && !!target.closest('.river-gauge'),
    /** The hours of the time line: three days back and as far as the forecasts go. */
    steps(): Date[] {
      const now = Math.round(Date.now() / HOUR), end = Math.max(now, ...riversState().lines.map((l) => (Number.isFinite(l.end) ? l.end : 0)));
      return Array.from({ length: end - now + BACK + 1 }, (_, k) => new Date((now - BACK + k) * HOUR));
    },
    ageLine(now = new Date()): { text: string; stale: boolean } {
      const st = riversState(), g = pinned();
      if (filesFailed) return { text: 'River gauges did not load · tap to retry', stale: true };
      if (!online()) return { text: 'Rivers · needs a connection', stale: true };
      const own = g ? st.read ?? (st.lines[st.pin!.gauge!] ? st.lines[st.pin!.gauge!]!.read * HOUR : NaN) : Math.max(0, ...st.lines.map((l) => (Number.isFinite(l.read) ? l.read * HOUR : 0)));
      if (own > 0) { const at = Math.min(own, now.getTime()); return { text: `Gauge${g ? '' : 's'} read ${formatMinutesAgo(new Date(at), now)}`, stale: now.getTime() - at > STALE_GAUGE }; }
      return st.waiting ? { text: 'Reading the river gauges…', stale: false } : { text: st.problem ? 'River gauges did not answer · tap to retry' : 'No reading here', stale: true };
    },
    /** The card's source button. */
    short: (): string => (pinned() ? 'Gauge' : 'Estimate'),
    /** The parts it is made of, for the source menu. */
    sourceRows(now = new Date()) {
      const st = riversState(), issued = Math.max(0, ...st.lines.map((l) => l.issued ?? 0)), read = Math.max(0, ...st.lines.map((l) => (Number.isFinite(l.read) ? l.read * HOUR : 0)));
      const ago = (t: number) => (t ? formatMinutesAgo(new Date(Math.min(t, now.getTime())), now) : 'not loaded');
      return [
        { id: 'eccc-gauges', label: 'River gauges', detail: `Water Survey of Canada · ${st.gauges.length || 'all'} in Canada, live`, age: ago(read) },
        { id: 'bc-river-forecast', label: 'BC River Forecast Centre', detail: 'CLEVER · 325 gauges in BC · 10 days', age: issued ? `issued ${ago(issued)}` : 'not loaded' },
        { id: 'river-lines', label: 'River lines', detail: 'BC Freshwater Atlas; OpenStreetMap elsewhere; the flow the land yields from GEOGLOWS', age: 'comes with the app' },
      ];
    },
    needsRetry: () => filesFailed || (!!riversState().problem && !riversState().lines.some((l) => Number.isFinite(l.read))),
    retry(): void { start(); },
  };
}
