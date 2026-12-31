// The weather stations overlay: small neutral markers for the stations in
// view that measure what the layer shows (Kaden, Dec 26 2026), each with its
// newest measured value: air temperature, wind with an arrow, the past hour's
// precipitation, snow depth. The Map layer and the Summary show them all,
// without a value; a layer no station can speak to shows none. Tap one for its panel: what it measured over the
// past 48 hours, as measured. Not a layer: a switch in the map panel.
//
// Each source is asked only where its declared area reaches the screen (globe
// task 10). ECCC's and Avalanche Canada's stations, both Canada's, show first
// and always; the others (app/stations/networks.ts) fill the room between
// them, highest first, so markers never cover each other (Dec 21).
//
// Zoomed out (Kaden, Dec 22, in Ontario: "there are none within a large
// radius"): every network's stations are thinned to fit, ECCC's too, and
// Avalanche Canada's, asked one by one, wait for a closer look.
//
// A moved map keeps the markers it has while it asks (Kaden, Dec 21: they
// "flash in and out when zooming and panning"): new ones join as they come, and
// those that no longer belong go once every source has answered. Markers just
// off the screen stay too, so a map moved back finds them there.
//
// Online only. Asked politely: only while the switch is on and the map has
// settled (600 ms after it stops), only the stations in view, ECCC by whole
// degree cells (5° zoomed out) kept five minutes, Avalanche Canada's list once a day and each
// station's readings kept ten minutes. Without signal (or with "Saved data
// only") the markers go and nothing is asked.
//
// No v8 design exists; markers and panel are built from tokens and the
// existing grow panel, fact tiles and chart style.
import './stations.css';
import { onScreen } from '../map/on-screen';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { maplibregl } from '../map/maplibre';
import { cellsFor, inBox, isStale, markerLabel, newest, onlyAtSea, readingFor, samePlace, spread, type Box, type Station, type StationLatest, type StationObservation, type StationReading } from '../../core/stations/stations';
import { formatElevation } from '../../core/units/format';
import { boxOfBounds, touches } from '../../core/sources/area';
import * as eccc from '../../adapters/eccc-swob/swob';
import * as avcan from '../../adapters/avcan-weather/stations';
import * as chs from '../../adapters/chs-gauges/gauges';
import * as madis from '../../adapters/noaa-madis/madis';
import { HOME_IDS, UNSURE_SNOW } from '../../adapters/station-relay/relay';
import { stationNetworks } from './networks';
import { openPanel } from '../shell/panel';
import { CHART_HOURS, stationPanelBody } from './station-panel';

const H = 3_600_000;
const DEBOUNCE_MS = 600;
const ECCC_TTL = 5 * 60_000;
const AVCAN_LIST_TTL = 24 * H;
const AVCAN_TTL = 10 * 60_000;
const SERIES_TTL = 5 * 60_000;
/** Below this zoom the view holds too many stations to ask for politely. */
export const MIN_ZOOM = 5;
/** Below this zoom, or when the view needs more cells than MAX_CELLS, ECCC is asked by larger cells, and only for the past few hours. */
const WIDE_ZOOM = 7;
const WIDE_CELL = 5;
/** At most this many cells in one view. */
const MAX_CELLS = 12;
/** Avalanche Canada answers one station at a time: at most this many asked per view. */
const MAX_AVCAN = 20;
/** An Avalanche Canada station this close to an ECCC one is the same station: ECCC's is shown. */
const SAME_PLACE_KM = 0.3;
/** Airports' published places are rounded, some to a kilometre. */
const SAME_AIRPORT_KM = 2;
/** The other networks' markers stand at least this far apart on screen, and there are at most this many in all. */
const GAP_PX = 40;
const MAX_ADDED = 60;
/** Markers this many screens off the edge stay on the map. */
const NEAR_SCREENS = 1;
/** Avalanche Canada's own words, shown with its data (avalanche.ca, station pages). */
const AVCAN_NOTICE = 'Avalanche Canada makes no guarantee regarding the completeness or accuracy of this data.';

const ARROW = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1 10 10 6 8 2 10z" fill="currentColor"/></svg>';

const NOTICES: Readonly<Record<string, string>> = { [avcan.source.id]: AVCAN_NOTICE, [chs.source.id]: chs.NOTICE, [madis.source.id]: madis.DISCLAIMER, [madis.home.id]: madis.DISCLAIMER };
const isHome = (s: Station) => s.sourceId === madis.home.id || HOME_IDS.has(s.sourceId);

export interface StationsOptions {
  enabled: boolean;
  /** What the layer shown wants of the stations; null for none of them. */
  reading: StationReading | null;
  pin: () => { lat: number; lon: number } | null;
  savedOnly: () => boolean;
  /** The markers on the map changed. */
  onShown?: () => void;
  fetchFn?: typeof fetch;
}

interface Shown { marker: Marker; el: HTMLButtonElement; data: StationLatest }

export function setupStations(map: MapLibreMap, opts: StationsOptions) {
  const fetchFn: typeof fetch = opts.fetchFn ?? ((input, init) => fetch(input, init));
  let enabled = opts.enabled;
  let reading = opts.reading;
  let timer = 0;
  let generation = 0;
  const shown = new Map<string, Shown>();
  const ecccCells = new Map<string, { at: number; list: Promise<StationLatest[]> }>();
  let avcanList: { at: number; list: Promise<Station[]> } | null = null;
  const avcanLatest = new Map<string, { at: number; obs: Promise<StationObservation[]> }>();
  const series = new Map<string, { at: number; obs: Promise<StationObservation[]> }>();

  const networks = stationNetworks(fetchFn);

  /** The reading this layer's marker stands for; null when the station does not measure it, and is not on this layer's map. */
  const readingOf = (s: StationLatest) => (reading === 'snow' && UNSURE_SNOW.test(s.station.id) ? null : readingFor(s, reading));

  const online = () => navigator.onLine && !opts.savedOnly();
  const status = (s: string) => { document.body.dataset.stations = s; };
  status(enabled ? 'loading' : 'off');

  function viewBox(): Box {
    const b = onScreen(map);
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  function ecccCell(cell: Box, now: Date, wide: boolean): Promise<StationLatest[]> {
    const key = cell.join(',');
    const had = ecccCells.get(key);
    if (had && now.getTime() - had.at < ECCC_TTL) return had.list;
    const list = eccc.fetchLatest(cell, now, fetchFn, wide ? eccc.WIDE_WINDOW_H : eccc.LATEST_WINDOW_H);
    ecccCells.set(key, { at: now.getTime(), list });
    list.catch(() => ecccCells.delete(key));
    return list;
  }

  function avcanStations(now: Date): Promise<Station[]> {
    if (avcanList && now.getTime() - avcanList.at < AVCAN_LIST_TTL) return avcanList.list;
    const list = avcan.fetchStations(fetchFn);
    avcanList = { at: now.getTime(), list };
    // Unreadable from here (no network, or the browser may not read it): ask again in half an hour, ECCC's stations show alone meanwhile.
    list.catch(() => { if (avcanList) avcanList.at = now.getTime() - AVCAN_LIST_TTL + 30 * 60_000; });
    return list;
  }

  function avcanDay(id: string, now: Date): Promise<StationObservation[]> {
    const had = avcanLatest.get(id);
    if (had && now.getTime() - had.at < AVCAN_TTL) return had.obs;
    const obs = avcan.fetchMeasurements(id, new Date(now.getTime() - 24 * H), fetchFn);
    avcanLatest.set(id, { at: now.getTime(), obs });
    obs.catch(() => avcanLatest.delete(id));
    return obs;
  }

  async function refresh(): Promise<void> {
    const mine = ++generation;
    if (!enabled) { clear(); status('off'); return; }
    const shows = reading;
    if (!shows) { clear(); status('none'); return; }
    if (!online()) { clear(); status('offline'); return; }
    if (map.getZoom() < MIN_ZOOM) { clear(); status('zoomed-out'); return; }
    const box = viewBox();
    const screen = boxOfBounds(onScreen(map));
    const onLand = !onlyAtSea(shows), ecccHere = onLand && touches(eccc.source.area, screen);
    const near = cellsFor(box);
    const wide = map.getZoom() < WIDE_ZOOM || near.length > MAX_CELLS;
    const avcanHere = onLand && !wide && touches(avcan.source.area, screen);
    const others = networks.filter((n) => touches(n.area, screen) && !n.without?.includes(shows));
    if (!ecccHere && !avcanHere && !others.length) { clear(); status('outside'); return; }
    // Only the cells the source's area touches are asked for.
    const cells = (wide ? cellsFor(box, WIDE_CELL) : near).filter((c) => ecccHere && touches(eccc.source.area, c));
    if (cells.length > MAX_CELLS) { clear(); status('zoomed-out'); return; }
    status('loading');
    const now = new Date();
    const answered = (await Promise.allSettled(cells.map((c) => ecccCell(c, now, wide))))
      .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      .filter((s) => inBox(s.station, box) && readingOf(s));
    if (mine !== generation) return;
    const isShown = (s: Station) => shown.has(s.id);
    const project = (s: { lat: number; lon: number }) => map.project([s.lon, s.lat]);
    const fits = wide ? new Set(spread(answered.map((s) => s.station), [], project, GAP_PX, MAX_ADDED, isShown).map((s) => s.id)) : null;
    const fromEccc = fits ? answered.filter((s) => fits.has(s.station.id)) : answered;
    const alone = !avcanHere && !others.length;
    render(fromEccc, alone);
    if (alone) status(String(inView()));

    // Avalanche Canada's mountain stations, added when they answer.
    let base = fromEccc;
    if (avcanHere) {
      try {
        const list = (await avcanStations(now))
          .filter((s) => inBox(s, box) && !fromEccc.some((e) => samePlace(e.station, s, SAME_PLACE_KM)))
          .slice(0, MAX_AVCAN);
        const withObs = await Promise.all(list.map(async (station): Promise<StationLatest> => {
          const observations = await avcanDay(station.id, now).catch(() => []);
          return { station, latest: newest(observations), observations };
        }));
        if (mine !== generation) return;
        base = [...fromEccc, ...withObs.filter(readingOf)];
        render(base, false);
      } catch { /* ECCC's stations alone */ }
    }

    let all = base;
    // The other networks, each as it answers, in the room between. The list's order decides who wins a place, not who answers first.
    const free = (list: readonly Station[], taken: readonly StationLatest[], km: number) =>
      list.filter((s) => inBox(s, box) && !taken.some((t) => samePlace(t.station, s, km)));
    const choose = (list: readonly Station[], max: number, taken: readonly Station[] = []) => spread(free(list, base, SAME_PLACE_KM), [...base.map((b) => b.station), ...taken], project, GAP_PX, max, isShown);
    const answers: StationLatest[][] = networks.map(() => []);
    await Promise.allSettled(others.map(async (n) => {
      answers[networks.indexOf(n)] = (await n.latest(box, now, choose, shows)).filter(readingOf);
      if (mine !== generation) return;
      all = [...base];
      let room = MAX_ADDED;
      networks.forEach((net, i) => {
        const byId = new Map(answers[i]!.map((s) => [s.station.id, s]));
        const km = net.airports ? SAME_AIRPORT_KM : SAME_PLACE_KM;
        const picked = spread(free(answers[i]!.map((s) => s.station), all, km), all.map((s) => s.station), project, GAP_PX, room, isShown);
        room -= picked.length;
        all.push(...picked.map((s) => byId.get(s.id)!));
      });
      render(all, false);
    }));
    if (mine !== generation) return;
    render(all, true);
    status(String(inView()));
  }

  function schedule(ms = DEBOUNCE_MS) {
    clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), ms);
  }

  function clear() {
    if (!shown.size) return;
    for (const s of shown.values()) s.marker.remove();
    shown.clear();
    opts.onShown?.();
  }

  function fill(s: Shown) {
    const { station } = s.data, latest = readingOf(s.data);
    const label = markerLabel(latest, reading);
    const stale = isStale(latest, new Date());
    s.el.dataset.stale = String(stale);
    s.el.dataset.arrow = String(label?.arrow != null);
    const dot = s.el.querySelector<HTMLElement>('.station-dot')!;
    dot.innerHTML = label?.arrow != null ? ARROW : '';
    if (label?.arrow != null) dot.dataset.arrow = String(label.arrow);
    else delete dot.dataset.arrow;
    turnArrow(dot);
    const value = s.el.querySelector<HTMLElement>('.station-value')!;
    value.textContent = label?.text ?? '';
    value.hidden = !label;
    const elev = station.elevation !== null ? `, ${formatElevation(station.elevation)}` : '';
    s.el.setAttribute('aria-label', `${isHome(station) ? 'Home weather station' : 'Weather station'} ${station.name}${elev}${label ? `, ${label.spoken}` : ''}${stale && latest ? ', older reading' : ''}`);
  }

  /** Arrows point over the ground: a turned map turns them with it. */
  function turnArrow(dot: HTMLElement) {
    const svg = dot.querySelector<SVGElement>('svg');
    if (svg && dot.dataset.arrow) svg.style.transform = `rotate(${Math.round(Number(dot.dataset.arrow) - map.getBearing())}deg)`;
  }

  /** How many stand on the screen itself (for tests). */
  function inView(): number {
    const box = viewBox();
    return [...shown.values()].filter((s) => inBox(s.data.station, box)).length;
  }

  /** Off the screen, but near enough to keep. */
  function justOff(s: Station): boolean {
    const [w, so, e, n] = viewBox();
    const dx = (e - w) * NEAR_SCREENS, dy = (n - so) * NEAR_SCREENS;
    return !inBox(s, [w, so, e, n]) && inBox(s, [w - dx, so - dy, e + dx, n + dy]);
  }

  /** Draws these stations; `whole`: every source has answered, so markers that no longer belong go. */
  function render(list: StationLatest[], whole: boolean) {
    const keep = new Set(list.map((s) => s.station.id));
    if (whole) for (const [id, s] of shown) if (!keep.has(id) && !justOff(s.data.station)) { s.marker.remove(); shown.delete(id); }
    for (const data of list) {
      let s = shown.get(data.station.id);
      if (!s) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'station-marker';
        // Its panel stands on the bottom edge with the screen's full height, wherever the marker is (Kaden, Dec 3).
        el.dataset.panelAnchor = 'bottom';
        el.dataset.station = data.station.id;
        el.dataset.home = String(isHome(data.station));
        el.innerHTML = '<span class="station-dot"></span><span class="station-value"></span>';
        el.addEventListener('click', (e) => { e.stopPropagation(); open(s!); });
        const marker = new maplibregl.Marker({ element: el, anchor: 'center', opacityWhenCovered: 0 }).setLngLat([data.station.lon, data.station.lat]).addTo(map);
        s = { marker, el, data };
        shown.set(data.station.id, s);
      } else {
        s.data = data;
      }
      fill(s);
    }
    opts.onShown?.();
  }

  function seriesFor(st: Station, now: Date): Promise<StationObservation[]> {
    const had = series.get(st.id);
    if (had && now.getTime() - had.at < SERIES_TTL) return had.obs;
    const from = new Date(Math.floor(now.getTime() / H) * H - CHART_HOURS * H);
    const other = networks.find((n) => n.holds(st));
    const obs = other ? other.series(st, from, now)
      : st.sourceId === avcan.source.id ? avcan.fetchMeasurements(st.id, from, fetchFn) : eccc.fetchSeries(st.id, from, fetchFn);
    series.set(st.id, { at: now.getTime(), obs });
    obs.catch(() => series.delete(st.id));
    return obs;
  }

  function open(s: Shown) {
    const { station, latest } = s.data;
    const now = new Date();
    const isAvcan = station.sourceId === avcan.source.id;
    const panel = stationPanelBody({ station, latest, pin: opts.pin(), now, notice: NOTICES[station.sourceId], home: isHome(station) });
    openPanel({
      origin: s.el,
      title: station.name,
      caption: `${station.provider}${station.elevation !== null ? ` · ${formatElevation(station.elevation)}` : ''}`,
      body: panel.body,
    });
    const publisher = networks.find((n) => n.holds(station))?.publisher ?? (isAvcan ? avcan.source.publisher : eccc.source.publisher);
    if (!online()) { panel.setFailed(publisher); return; }
    seriesFor(station, now).then(panel.setSeries, () => panel.setFailed(publisher));
  }

  map.on('moveend', () => { if (enabled) schedule(); });
  map.on('rotate', () => { for (const s of shown.values()) turnArrow(s.el.querySelector<HTMLElement>('.station-dot')!); });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('offline', () => schedule(0));
  if (enabled) schedule(0);

  return {
    setEnabled(on: boolean) {
      enabled = on;
      schedule(0);
    },
    /** The layer changed: the stations without its reading go at once, and those that have it take their room. */
    setReading(next: StationReading | null) {
      if (next === reading) return;
      reading = next;
      for (const [id, s] of shown) {
        if (readingOf(s.data)) fill(s);
        else { s.marker.remove(); shown.delete(id); }
      }
      // Said at once, not when the timer fires: until then the count would still be the last layer's.
      if (enabled) { status('loading'); schedule(0); }
    },
    /** Units changed: the labels are written again. */
    redraw() {
      for (const s of shown.values()) fill(s);
    },
    /** "Saved data only" or the connection changed. */
    refresh() { schedule(0); },
    /** A map tap that landed on a station marker (it opens the station, not a pin). */
    hit(target: EventTarget | null): boolean {
      return target instanceof Element && !!target.closest('.station-marker');
    },
  };
}

