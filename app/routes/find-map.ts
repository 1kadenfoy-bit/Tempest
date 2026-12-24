// The hikes on the map (Find and Trips): their lines, and a round white pin on
// a stem at the end of each, with what kind of hike it is. The one picked wears
// its name. Where pins would lie on each other, the later ones shrink to dots.
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import { maplibregl } from '../map/maplibre';
import { el } from '../shell/dom';
import { icons, type IconName } from '../shell/icons';
import { colorToken, type Theme } from '../theme/tokens';
import type { LngLat } from '../../core/routes/join';
import type { HikeId } from './views';

export interface PinHike { id: HikeId; name: string; line: LngLat[]; icon: 'hike' | 'tent' | 'ski'; /** Among my trips. */ badge: 'saved' | 'done' | null }

const LINES = 'hike-lines';
const CASING = 'hike-lines-casing';
/** Pins closer than this on the screen lie on each other (points). */
const APART = 46;
const ICON: Record<PinHike['icon'], IconName> = { hike: 'hike', tent: 'tent', ski: 'mapPeaks' };

/** Which of these stand clear of the ones before them: the rest are drawn small. */
export function clearOnes(at: readonly { x: number; y: number }[], apart = APART): boolean[] {
  const kept: { x: number; y: number }[] = [];
  return at.map((p) => {
    const clear = kept.every((k) => Math.hypot(k.x - p.x, k.y - p.y) >= apart);
    if (clear) kept.push(p);
    return clear;
  });
}

export function hikePins(map: MapLibreMap) {
  let shown: { hike: PinHike; marker: Marker; root: HTMLElement }[] = [];
  let picked: HikeId | null = null;
  let drawn = '';

  /** The picked one first, then the closest: each full size where it has the room. */
  function settle() {
    const order = [...shown].sort((a, b) => Number(b.hike.id === picked) - Number(a.hike.id === picked));
    const clear = clearOnes(order.map((s) => map.project(s.marker.getLngLat())));
    order.forEach((s, i) => { s.root.dataset.small = String(!clear[i]); s.root.style.zIndex = String(order.length - i); });
  }
  map.on('moveend', settle);

  function make(h: PinHike) {
    const root = el('div', 'hike-pin');
    const face = el('button', 'hike-pin-face');
    face.type = 'button';
    face.setAttribute('aria-label', h.name);
    face.innerHTML = icons[h.badge === 'done' ? 'check' : ICON[h.icon]];
    face.append(el('span', 'hike-pin-name', h.name));
    if (h.badge) root.dataset.badge = h.badge;
    root.append(face);
    const marker = new maplibregl.Marker({ element: root, anchor: 'bottom', opacityWhenCovered: '1' }).setLngLat(h.line[h.line.length - 1]!).addTo(map);
    return { hike: h, marker, root };
  }

  const lines = (list: readonly PinHike[]): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: list.map((h) => ({ type: 'Feature', properties: { picked: h.id === picked }, geometry: { type: 'LineString', coordinates: h.line } })),
  });

  return {
    /** Of these hikes, the picked one and then the first `most` whose pins stand clear of each other. */
    apart<T extends { id: HikeId; line: LngLat[] }>(list: readonly T[], chosen: HikeId | null, most: number): T[] {
      const order = [...list].sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen));
      const clear = clearOnes(order.map((h) => map.project(h.line[h.line.length - 1]!)));
      return order.filter((_, i) => clear[i]).slice(0, most);
    },
    addLayers(before: string | undefined, theme: Theme) {
      if (map.getSource(LINES)) return;
      map.addSource(LINES, { type: 'geojson', data: lines([]) });
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      map.addLayer({ id: CASING, type: 'line', source: LINES, layout, paint: { 'line-color': colorToken('on-fill', theme), 'line-width': ['case', ['get', 'picked'], 7, 4.5], 'line-opacity': 0.9 } }, before);
      map.addLayer({ id: LINES, type: 'line', source: LINES, layout, paint: { 'line-color': colorToken('accent', theme), 'line-width': ['case', ['get', 'picked'], 4, 2.2] } }, before);
    },
    recolour(theme: Theme) {
      if (!map.getLayer(LINES)) return;
      map.setPaintProperty(CASING, 'line-color', colorToken('on-fill', theme));
      map.setPaintProperty(LINES, 'line-color', colorToken('accent', theme));
    },
    /** These hikes on the map; `withLines` for near enough to see them. */
    show(list: readonly PinHike[], chosen: HikeId | null, withLines: boolean) {
      picked = chosen;
      const key = JSON.stringify([list.map((h) => [h.id, h.name, h.badge, h.line.length]), chosen, withLines]);
      if (key === drawn) return;
      drawn = key;
      const keep = new Map(shown.map((s) => [`${s.hike.id}|${s.hike.name}|${s.hike.badge}`, s]));
      shown = list.map((h) => { const k = `${h.id}|${h.name}|${h.badge}`, have = keep.get(k); keep.delete(k); return have ?? make(h); });
      keep.forEach((s) => s.marker.remove());
      for (const s of shown) s.root.dataset.picked = String(s.hike.id === chosen);
      (map.getSource(LINES) as GeoJSONSource | undefined)?.setData(lines(withLines ? list : []));
      document.body.dataset.hikePins = String(shown.length);
      settle();
    },
    /** The hike whose pin a tap landed on. */
    hit(target: EventTarget | null): HikeId | null {
      return (target instanceof Node ? shown.find((s) => s.root.contains(target))?.hike.id : null) ?? null;
    },
  };
}
