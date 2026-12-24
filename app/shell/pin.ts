// The pin: always present. It starts on the user's location ("You"), moves
// where the map is tapped, and snaps back with locate-me. Its label is a tag:
// the layer's value on its colour, then the place's name.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Readout } from '../../layers/contract';
import { elevationAt } from '../map/elevation';
import { metresPerPoint } from '../../core/geo/mercator';
import { metresApart } from '../../core/geo/tags';
import { retryDelay } from '../../core/time/retry';
import { maplibregl } from '../map/maplibre';
import { valueChip } from './map-tag';
import { terrainAt } from './pin-terrain';

export type PinKind = 'you' | 'dropped' | 'last';

export interface PinState {
  lng: number;
  lat: number;
  kind: PinKind;
  /** Place name for a dropped pin, when a named feature is close. */
  name: string | null;
  elevation: number | null;
}

export function pinLabel(p: PinState): { short: string; long: string } {
  if (p.kind === 'you') return { short: 'You', long: 'Your location' };
  if (p.kind === 'last') return { short: 'Last pin', long: p.name ?? 'Last pin used' };
  return { short: p.name ?? 'Pin', long: p.name ?? 'Dropped pin' };
}

/** The width the round buttons and the height tag take at the map's right edge (px). */
export const RIGHT_COLUMN = 86;

export function createPin(map: MapLibreMap, onChange: (p: PinState) => void) {
  const el = document.createElement('div');
  el.className = 'pin';
  el.innerHTML = '<span class="pin-readout" role="status"><span class="readout-text"></span></span><span class="pin-dot"></span>';
  const text = el.querySelector<HTMLElement>('.readout-text')!;
  const marker = new maplibregl.Marker({ element: el, anchor: 'center' });
  let state: PinState | null = null;
  /** The height picked over the pin on the height tag (m); null at the ground. */
  let picked: number | null = null;
  let readoutValue: Readout = { value: '' };
  let readoutSet = false;
  /** What the ground is here ("Alpine", "Glacier"), for when there is no place name. */
  let terrain: string | null = null;
  let seq = 0;

  const render = (notify = true) => {
    if (!state) return;
    // The value, then the name, nothing more: the height is on the card and on the height tag. While
    // the data is still coming in, just a small spinning wheel: no "…" placeholders.
    // The place's name if there is one; otherwise what the ground is; otherwise the plain label (a dropped pin's "Pin").
    const name = state.name ?? terrain ?? (state.kind === 'you' ? null : pinLabel(state).short);
    const r = readoutValue;
    const loading = !readoutSet || r.value === '…' || state.elevation === null;
    readout.dataset.loading = String(loading);
    text.innerHTML = '';
    if (loading) {
      const wheel = document.createElement('span');
      wheel.className = 'pin-spinner';
      wheel.setAttribute('role', 'progressbar');
      wheel.setAttribute('aria-label', 'Loading');
      text.append(wheel);
    } else {
      if (r.value) text.append(valueChip({ text: r.short ?? r.value, color: r.color }));
      // With no value on this layer (Routes), a pin that has no name says what it is.
      const said = name ?? (r.value ? '' : pinLabel(state).short);
      if (said) {
        const place = document.createElement('span');
        place.className = 'pin-name';
        place.textContent = said;
        text.append(place);
      }
    }
    keepInside();
    if (notify) onChange(state);
  };

  // Centre the readout over the pin (Kaden, Nov 16), shifted only as far as
  // needed to stay on screen near an edge.
  const readout = el.querySelector<HTMLElement>('.pin-readout')!;
  const keepInside = () => {
    const w = readout.offsetWidth;
    if (!w) return;
    const pinX = el.getBoundingClientRect().left + el.offsetWidth / 2;
    const edge = 8;
    // The round buttons have the right edge of the map.
    const right = innerWidth - RIGHT_COLUMN;
    let left = -w / 2;
    if (pinX + left + w > right) left = right - w - pinX;
    if (pinX + left < edge) left = edge - pinX;
    readout.style.left = `${el.offsetWidth / 2 + left}px`;
  };
  let keepFrame = 0;
  const scheduleKeep = () => { cancelAnimationFrame(keepFrame); keepFrame = requestAnimationFrame(keepInside); };
  map.on('move', scheduleKeep);
  map.on('moveend', scheduleKeep);

  const set = (next: Omit<PinState, 'elevation'>) => {
    state = { ...next, elevation: null };
    picked = null;
    marker.setLngLat([next.lng, next.lat]).addTo(map);
    terrain = null;
    const mine = ++seq;
    // The pin is named from a labelled place right next to it, once the map has drawn it; if there is none, by what the ground is.
    const nameIt = () => {
      if (!state || seq !== mine) return;
      if (!state.name && state.kind === 'you') {
        const found = nameNear(map, map.project([state.lng, state.lat]), 50);
        if (found) { state.name = found; render(false); return; }
      }
      if (!state.name && !terrain) {
        const t = terrainAt(map, state.lng, state.lat);
        if (t) { terrain = t; render(false); }
      }
    };
    render();
    nameIt();
    if (!next.name) map.once('idle', nameIt);
    // The height under the pin. Without signal, or when its terrain piece did
    // not come, it is asked again when the signal is back, or soon (then less
    // often): before Nov 28 a drop mid-load left the pin's wheel spinning for good.
    const height = (tries: number) => elevationAt(next.lng, next.lat)
      .then((m) => { if (mine === seq && state) { state.elevation = m; render(); } })
      .catch(() => {
        if (mine !== seq) return;
        const wait = retryDelay(tries);
        if (!navigator.onLine) addEventListener('online', () => { if (mine === seq) void height(0); }, { once: true });
        else if (wait !== null) setTimeout(() => { if (mine === seq) void height(tries + 1); }, wait);
      });
    void height(0);
  };

  /** The layer's readout for the pin at the cursor: the value in bold, its notes muted. */
  const setReadout = (r: Readout) => { readoutValue = r; readoutSet = true; render(false); };
  return {
    set,
    setReadout,
    get: () => state,
    /** The height picked over the pin, or null at the ground. Moving the pin comes back to the ground. */
    picked: () => picked,
    /** Read the weather this high over the pin; null for its ground. */
    pick(height: number | null) {
      if (height === picked || !state) return;
      picked = height;
      onChange(state);
    },
  };
}

/** Labels of whole countries, regions and seas: a name of last resort, since they cover far more than the pin. */
const BROAD = new Set(['country', 'region', 'state', 'macroregion', 'ocean', 'sea', 'marine_area', 'continent']);

/** Where a drawn label sits, in screen pixels: a point label's spot, a line label's middle. */
function labelSpot(map: MapLibreMap, f: { geometry: GeoJSON.Geometry }): { x: number; y: number } | null {
  const g = f.geometry;
  if (g.type !== 'Point' && g.type !== 'LineString') return null;
  let c: unknown = g.coordinates;
  if (g.type === 'LineString') { const l = c as number[][]; c = l[Math.floor(l.length / 2)]; }
  const [lng, lat] = c as number[];
  return typeof lng === 'number' && typeof lat === 'number' ? map.project([lng, lat]) : null;
}

/**
 * Name of the nearest labelled feature to a screen point, from the labels the
 * map draws (anywhere on the globe): peaks first, then other places, with a
 * whole country, region or sea only when nothing nearer is labelled. Of
 * features alike, the nearest wins.
 */
export function nameNear(map: MapLibreMap, point: { x: number; y: number }, radius = 28): string | null {
  // Looking along the mountains, a label just over the point on screen can belong to a place far behind it.
  const here = map.unproject([point.x, point.y]);
  const reach = 1.5 * radius * metresPerPoint(map.getZoom(), here.lat);
  const near = (g: GeoJSON.Geometry) => g.type !== 'Point' || metresApart(here, { lng: g.coordinates[0]!, lat: g.coordinates[1]! }) <= reach;
  const feats = map.queryRenderedFeatures([[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]])
    .filter((f) => typeof f.properties?.name === 'string' && f.layer.type === 'symbol' && near(f.geometry));
  if (!feats.length) return null;
  const rank = (k: unknown) => (k === 'peak' ? 0 : BROAD.has(String(k)) ? 3 : k === 'locality' || k === 'neighbourhood' ? 2 : 1);
  const far = (f: (typeof feats)[number]) => {
    const at = labelSpot(map, f);
    return at ? Math.hypot(at.x - point.x, at.y - point.y) : radius;
  };
  const ranked = feats.map((f) => ({ f, r: rank(f.properties.kind), d: far(f) }));
  ranked.sort((a, b) => a.r - b.r || a.d - b.d);
  return String(ranked[0]!.f.properties.name);
}
