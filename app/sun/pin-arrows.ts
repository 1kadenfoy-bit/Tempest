// The Sun layer's directions at the pin (Kaden, Dec 13, 2026): rays from the
// pin toward where the sun rises and sets on the cursor's day, and toward where
// it stands at the cursor's time; the same for the moon. Worked out on the
// phone (core/sun/astro.ts), so they need no connection. They turn with the
// map, so a ray always points the true compass way on screen.
//
// No v8 design: the plainest version. Rise and set are thin dashed rays with
// their time at the end; "now" is a solid ray ending in a dot (the sun filled,
// the moon hollow), shown only while it is above the horizon. The sun's colour
// is the UV scale's yellow (data colour); the moon's is the ink.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { maplibregl } from '../map/maplibre';
import { keepOnGround } from '../map/on-ground';
import { moonDay, moonPosition, sunDay, sunPosition, MOON_HORIZON, SUN_HORIZON } from '../../core/sun/astro';
import { UV_STOPS } from '../../core/sun/uv';
import { dayStart } from '../../core/time/window';
import { formatClock } from '../../core/units/format';

const SIZE = 240;
const C = SIZE / 2;
/** Ray lengths in screen points: the sun's reach a little further than the moon's, so their labels do not sit on each other. */
const SUN_R = 78;
const MOON_R = 56;
const SUN_COLOUR = UV_STOPS[2]!.color;
const NS = 'http://www.w3.org/2000/svg';

export interface ArrowsAt { lat: number; lon: number; time: Date }

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** A point at a compass direction (degrees, clockwise from north) and distance, on screen with the map turned by `bearing`. */
function at(azimuth: number, r: number, bearing: number): [number, number] {
  const a = ((azimuth - bearing) * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

export function setupPinArrows(map: MapLibreMap) {
  const el = document.createElement('div');
  el.className = 'sun-arrows';
  el.setAttribute('aria-hidden', 'true');
  el.dataset.shown = 'false';
  const root = svg('svg', { width: SIZE, height: SIZE, viewBox: `0 0 ${SIZE} ${SIZE}` });
  el.append(root);
  const marker = new maplibregl.Marker({ element: el, anchor: 'center' });
  keepOnGround(map, marker);
  let added = false;
  let last: ArrowsAt | null = null;

  function ray(azimuth: number, r: number, colour: string, kind: 'rise' | 'set' | 'now', label: string | null, bearing: number, moon: boolean) {
    const [x, y] = at(azimuth, r, bearing);
    const [sx, sy] = at(azimuth, 12, bearing);
    const dash = kind === 'now' ? {} : { 'stroke-dasharray': '4 4' };
    root.append(svg('line', { x1: sx, y1: sy, x2: x, y2: y, class: 'sun-ray-halo', 'stroke-width': kind === 'now' ? 5 : 4, ...dash }));
    root.append(svg('line', { x1: sx, y1: sy, x2: x, y2: y, stroke: colour, 'stroke-width': kind === 'now' ? 2.5 : 1.5, 'stroke-linecap': 'round', ...dash, 'data-ray': `${moon ? 'moon' : 'sun'}-${kind}` }));
    if (kind === 'now') {
      root.append(svg('circle', { cx: x, cy: y, r: 6, class: 'sun-ray-halo-dot' }));
      root.append(svg('circle', { cx: x, cy: y, r: 5, fill: moon ? 'none' : colour, stroke: colour, 'stroke-width': 2 }));
    }
    if (label) {
      const [lx, ly] = at(azimuth, r + 14, bearing);
      const t = svg('text', { x: lx, y: ly + 4, 'text-anchor': 'middle', class: 'sun-ray-label' });
      t.textContent = label;
      root.append(t);
    }
  }

  function draw() {
    root.replaceChildren();
    if (!last) return;
    const { lat, lon, time } = last;
    const bearing = map.getBearing();
    const start = dayStart(time);
    const end = dayStart(new Date(start.getTime() + 36 * 3_600_000));
    const sun = sunDay(start, lat, lon, end);
    const moon = moonDay(start, lat, lon, end);
    const moonColour = getComputedStyle(el).getPropertyValue('--ink').trim() || 'currentColor';
    if (moon.rise) ray(moonPosition(moon.rise, lat, lon).azimuth, MOON_R, moonColour, 'rise', formatClock(moon.rise, true), bearing, true);
    if (moon.set) ray(moonPosition(moon.set, lat, lon).azimuth, MOON_R, moonColour, 'set', formatClock(moon.set, true), bearing, true);
    if (sun.rise) ray(sunPosition(sun.rise, lat, lon).azimuth, SUN_R, SUN_COLOUR, 'rise', formatClock(sun.rise, true), bearing, false);
    if (sun.set) ray(sunPosition(sun.set, lat, lon).azimuth, SUN_R, SUN_COLOUR, 'set', formatClock(sun.set, true), bearing, false);
    const m = moonPosition(time, lat, lon);
    if (m.altitude > MOON_HORIZON) ray(m.azimuth, MOON_R, moonColour, 'now', null, bearing, true);
    const s = sunPosition(time, lat, lon);
    if (s.altitude > SUN_HORIZON) ray(s.azimuth, SUN_R, SUN_COLOUR, 'now', null, bearing, false);
  }

  map.on('rotate', () => { if (last) draw(); });

  return {
    /** Shown at this place and time, or hidden with null. */
    show(where: ArrowsAt | null) {
      last = where;
      if (!where) {
        if (added) { marker.remove(); added = false; }
        el.dataset.shown = 'false';
        return;
      }
      marker.setLngLat([where.lon, where.lat]);
      if (!added) {
        marker.addTo(map);
        added = true;
        // Under the pin and its readout: the rays start at the dot and never cover the words.
        // (MapLibre keeps markers next to the map's canvas: this goes before the first other marker, never under the canvas.)
        const first = el.parentElement?.querySelector('.maplibregl-marker');
        if (first && first !== el) first.before(el);
      }
      el.dataset.shown = 'true';
      draw();
    },
  };
}
