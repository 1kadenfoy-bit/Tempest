// The cameras overlay: a small neutral marker for each camera site in view,
// over every condition layer. Tap one for its newest pictures. Not a layer: a
// switch in the map panel, beside the weather stations.
//
// Three lists: BC's highway cameras (adapters/drivebc-cameras), the ski
// resorts' (adapters/resort-cameras, fixed, a marker for each) and everywhere
// else's, copied by the camera helper in 5° cells (adapters/camera-relay). Each
// is asked for once a day, and only where its area reaches the screen; a
// picture is asked for only when its camera is opened. Markers never cover each
// other: the mountains' cameras win the room, then the highways', then the
// towns' and rivers', the highest first in each, and more appear on zooming in.
// A moved map keeps the markers it has. Online only: without signal (or with
// "Saved data only") they go.
import './cameras.css';
import { onScreen } from '../map/on-screen';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { maplibregl } from '../map/maplibre';
import { CAMERA_SETTINGS, type CameraSetting, type CameraSite } from '../../core/cameras/cameras';
import { inBox, spread, type Box } from '../../core/stations/stations';
import { boxOfBounds, touches } from '../../core/sources/area';
import { formatElevation } from '../../core/units/format';
import * as drivebc from '../../adapters/drivebc-cameras/drivebc';
import { cellKeys } from '../../adapters/station-relay/relay';
import * as relay from '../../adapters/camera-relay/relay';
import { RESORT_CAMERAS, source as resorts } from '../../adapters/resort-cameras/resorts';
import { openPanel } from '../shell/panel';
import { icons } from '../shell/icons';
import { cameraPanelBody } from './camera-panel';

const LIST_TTL = 24 * 3_600_000;
const DEBOUNCE_MS = 200;
/** Below this zoom a province is too small for its cameras to mean anything. */
export const MIN_ZOOM = 5.5;
/** Markers stand at least this far apart on screen, and there are at most this many. */
const GAP_PX = 40;
const MAX_SHOWN = 80;
/** The badge stands this far above its place. */
const LIFT_PX = 16;

const settingOf = (s: CameraSite): CameraSetting =>
  s.sourceId === resorts.id ? 'mountain' : s.sourceId === drivebc.source.id ? 'road' : relay.settingOf(s.sourceId);

export interface CamerasOptions {
  enabled: boolean;
  pin: () => { lat: number; lon: number } | null;
  savedOnly: () => boolean;
  fetchFn?: typeof fetch;
}

export function setupCameras(map: MapLibreMap, opts: CamerasOptions) {
  const fetchFn: typeof fetch = opts.fetchFn ?? ((input, init) => fetch(input, init));
  let enabled = opts.enabled;
  let timer = 0;
  let generation = 0;
  const lists = new Map<string, { at: number; list: Promise<unknown> }>();
  const shown = new Map<string, Marker>();

  const status = (s: string) => { document.body.dataset.cameras = s; };
  status(enabled ? 'loading' : 'off');

  /** A list, asked for once a day. Out of reach just now: asked again the next time the map moves. */
  function daily<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const had = lists.get(key);
    if (had && Date.now() - had.at < LIST_TTL) return had.list as Promise<T>;
    const list = ask();
    lists.set(key, { at: Date.now(), list });
    list.catch(() => { if (lists.get(key)?.list === list) lists.delete(key); });
    return list;
  }

  async function copied(screen: Box): Promise<CameraSite[]> {
    const there = await daily('index', () => relay.fetchIndex(fetchFn));
    const cells = cellKeys(screen).filter((k) => there.has(k));
    // A part that cannot be reached leaves the other parts' cameras.
    return (await Promise.all(cells.map((k) => daily(k, () => relay.fetchCell(k, fetchFn)).catch(() => [])))).flat();
  }

  function clear() {
    for (const m of shown.values()) m.remove();
    shown.clear();
  }

  function open(site: CameraSite, el: HTMLElement) {
    openPanel({
      origin: el,
      title: site.name,
      caption: `${site.owner}${site.elevation !== null ? ` · ${formatElevation(site.elevation)}` : ''}`,
      body: cameraPanelBody({ site, pin: opts.pin(), now: new Date() }),
    });
  }

  function add(site: CameraSite) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'camera-marker';
    el.dataset.camera = site.id;
    // Its panel stands on the bottom edge, like a weather station's.
    el.dataset.panelAnchor = 'bottom';
    el.setAttribute('aria-label', `Camera ${site.name}`);
    el.innerHTML = `<span class="camera-badge">${icons.mapCamera}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); open(site, el); });
    shown.set(site.id, new maplibregl.Marker({ element: el, anchor: 'center', offset: [0, -LIFT_PX], opacityWhenCovered: 0 })
      .setLngLat([site.lon, site.lat]).addTo(map));
  }

  async function refresh(): Promise<void> {
    const mine = ++generation;
    if (!enabled) { clear(); status('off'); return; }
    if (!navigator.onLine || opts.savedOnly()) { clear(); status('offline'); return; }
    if (map.getZoom() < MIN_ZOOM) { clear(); status('zoomed-out'); return; }
    const b = onScreen(map);
    const screen = boxOfBounds(b);
    // Each list by itself: one that cannot be reached leaves the others' markers.
    const asks: Promise<readonly CameraSite[]>[] = [];
    if (touches(resorts.area, screen)) asks.push(Promise.resolve(RESORT_CAMERAS));
    if (touches(drivebc.source.area, screen)) asks.push(daily('drivebc', () => drivebc.fetchCameras(fetchFn)));
    const box: Box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    if (relay.sources.some((s) => touches(s.area, screen))) asks.push(copied(box));
    if (!asks.length) { clear(); status('outside'); return; }
    status('loading');
    const answers = await Promise.allSettled(asks);
    if (mine !== generation) return;
    const failed = answers.some((a) => a.status === 'rejected');
    const all = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : [])).filter((s) => inBox(s, box));
    const project = (s: { lat: number; lon: number }) => map.project([s.lon, s.lat]);
    const picked: CameraSite[] = [];
    for (const setting of CAMERA_SETTINGS) {
      picked.push(...spread(all.filter((s) => settingOf(s) === setting), picked, project, GAP_PX, MAX_SHOWN - picked.length, (s) => shown.has(s.id)));
    }
    const keep = new Set(picked.map((s) => s.id));
    for (const [id, m] of shown) if (!keep.has(id)) { m.remove(); shown.delete(id); }
    for (const s of picked) if (!shown.has(s.id)) add(s);
    status(failed ? 'failed' : String(keep.size));
  }

  function schedule(ms = DEBOUNCE_MS) {
    clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), ms);
  }

  map.on('moveend', () => { if (enabled) schedule(); });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('offline', () => schedule(0));
  if (enabled) schedule(0);

  return {
    setEnabled(on: boolean) { enabled = on; schedule(0); },
    /** "Saved data only" or the connection changed. */
    refresh() { schedule(0); },
    /** A map tap that landed on a camera marker (it opens the camera, not a pin). */
    hit(target: EventTarget | null): boolean {
      return target instanceof Element && !!target.closest('.camera-marker');
    },
  };
}
