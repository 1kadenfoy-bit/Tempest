// The cameras overlay: a small neutral marker for each camera site in view,
// over every condition layer. Tap one for its newest pictures. Not a layer: a
// switch in the map panel, beside the weather stations.
//
// The list of cameras is asked for once a day, and only where its source's
// area reaches the screen; a picture is asked for only when its camera is
// opened. BC's ski resorts have markers too, which open the resort's own live
// camera page instead (core/cameras/resorts.ts). Markers never cover each
// other: the resorts win the room, then the highest cameras (the passes), and
// more appear on zooming in. A moved map keeps the markers
// it has. Online only: without signal (or with "Saved data only") they go.
import './cameras.css';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { maplibregl } from '../map/maplibre';
import type { CameraSite } from '../../core/cameras/cameras';
import { RESORTS, type ResortCameras } from '../../core/cameras/resorts';
import { inBox, spread, type Box } from '../../core/stations/stations';
import { boxOfBounds, touches } from '../../core/sources/area';
import { formatElevation } from '../../core/units/format';
import * as drivebc from '../../adapters/drivebc-cameras/drivebc';
import { openPanel } from '../shell/panel';
import { icons } from '../shell/icons';
import { cameraPanelBody } from './camera-panel';

const LIST_TTL = 24 * 3_600_000;
const DEBOUNCE_MS = 200;
/** Below this zoom BC is too small for its cameras to mean anything. */
export const MIN_ZOOM = 5.5;
/** Markers stand at least this far apart on screen, and there are at most this many. */
const GAP_PX = 40;
const MAX_SHOWN = 80;
/** The badge stands this far above its place. */
const LIFT_PX = 16;

export interface CamerasOptions {
  enabled: boolean;
  pin: () => { lat: number; lon: number } | null;
  savedOnly: () => boolean;
  fetchFn?: typeof fetch;
}

const resortKey = (r: ResortCameras) => `resort:${r.id}`;

export function setupCameras(map: MapLibreMap, opts: CamerasOptions) {
  const fetchFn: typeof fetch = opts.fetchFn ?? ((input, init) => fetch(input, init));
  let enabled = opts.enabled;
  let timer = 0;
  let generation = 0;
  let list: { at: number; sites: Promise<CameraSite[]> } | null = null;
  const shown = new Map<string, Marker>();

  const status = (s: string) => { document.body.dataset.cameras = s; };
  status(enabled ? 'loading' : 'off');

  function sites(): Promise<CameraSite[]> {
    if (list && Date.now() - list.at < LIST_TTL) return list.sites;
    const asked = drivebc.fetchCameras(fetchFn);
    list = { at: Date.now(), sites: asked };
    // Out of reach just now: asked again the next time the map moves.
    asked.catch(() => { list = null; });
    return asked;
  }

  function clear() {
    for (const m of shown.values()) m.remove();
    shown.clear();
  }

  function open(site: CameraSite, el: HTMLElement) {
    openPanel({
      origin: el,
      icon: icons.mapCamera,
      title: site.name,
      caption: `${drivebc.source.publisher}${site.elevation !== null ? ` · ${formatElevation(site.elevation)}` : ''}`,
      body: cameraPanelBody({ site, pin: opts.pin(), now: new Date(), attribution: drivebc.source.attribution }),
    });
  }

  function place(id: string, el: HTMLElement, at: { lat: number; lon: number }) {
    el.className = 'camera-marker';
    el.dataset.camera = id;
    shown.set(id, new maplibregl.Marker({ element: el, anchor: 'center', offset: [0, -LIFT_PX], opacityWhenCovered: 0 })
      .setLngLat([at.lon, at.lat]).addTo(map));
  }

  /** A resort's marker is a link: its page opens in the browser, over the app. */
  function addResort(r: ResortCameras) {
    const a = document.createElement('a');
    a.href = r.page;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', `${r.name} live cameras, opens the resort’s page`);
    a.innerHTML = `<span class="camera-badge">${icons.mapCamera}</span><span class="camera-away" aria-hidden="true">↗</span>`;
    a.addEventListener('click', (e) => e.stopPropagation());
    place(resortKey(r), a, r);
  }

  function add(site: CameraSite) {
    const el = document.createElement('button');
    el.type = 'button';
    // Its panel stands on the bottom edge, like a weather station's.
    el.dataset.panelAnchor = 'bottom';
    el.setAttribute('aria-label', `Camera ${site.name}`);
    el.innerHTML = `<span class="camera-badge">${icons.mapCamera}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); open(site, el); });
    place(site.id, el, site);
  }

  async function refresh(): Promise<void> {
    const mine = ++generation;
    if (!enabled) { clear(); status('off'); return; }
    if (!navigator.onLine || opts.savedOnly()) { clear(); status('offline'); return; }
    if (map.getZoom() < MIN_ZOOM) { clear(); status('zoomed-out'); return; }
    if (!touches(drivebc.source.area, boxOfBounds(map.getBounds()))) { clear(); status('outside'); return; }
    status('loading');
    // The resorts are the app's own list: they show even when DriveBC cannot be reached.
    let all: CameraSite[] = [], failed = false;
    try { all = await sites(); } catch { failed = true; }
    if (mine !== generation) return;
    const b = map.getBounds();
    const box: Box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const project = (s: { lat: number; lon: number }) => map.project([s.lon, s.lat]);
    const resorts = spread(RESORTS.filter((r) => inBox(r, box)).map((r) => ({ ...r, elevation: null })), [], project, GAP_PX, MAX_SHOWN, (r) => shown.has(resortKey(r)));
    const picked = spread(all.filter((s) => inBox(s, box)), resorts, project, GAP_PX, MAX_SHOWN, (s) => shown.has(s.id));
    const keep = new Set([...resorts.map(resortKey), ...picked.map((s) => s.id)]);
    for (const [id, m] of shown) if (!keep.has(id)) { m.remove(); shown.delete(id); }
    for (const r of resorts) if (!shown.has(resortKey(r))) addResort(r);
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
