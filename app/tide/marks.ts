// The tide stations named on the map, as tags like the pin's: the height there
// now on its colour, rising or falling, and the station's name. Between the
// region and the harbour; closer in the pin says it all, further out the
// colours do.
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { roomFor, type Box } from '../../core/geo/tags';
import { pickMarks } from '../../core/tide/map';
import type { TideStation } from '../../core/tide/stations';
import { maplibregl } from '../map/maplibre';
import { roomForTags } from '../map/peaks';
import { canvasFont, el } from '../shell/dom';
import { valueChip, type TagValue } from '../shell/map-tag';

const FROM = 7, TO = 12.5, MOST = 4, TALL = 58, GAP = 8;

/** A predicted tag this close to a measured gauge is for the same place: the measurement is enough. */
const SAME_PX = 40;
/** The weather stations' markers on the map, with their values. */
function gaugeBoxes(): { x: number; y: number; box: Box }[] {
  return [...document.querySelectorAll('.station-marker')].map((m) => {
    const dot = m.querySelector('.station-dot')!.getBoundingClientRect(), value = m.querySelector('.station-value')!.getBoundingClientRect();
    return { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2, box: { x0: dot.left, y0: Math.min(dot.top, value.width ? value.top : dot.top), x1: Math.max(dot.right, value.right), y1: Math.max(dot.bottom, value.bottom) } };
  });
}

export function setupMarks(map: MapLibreMap, opts: { value(s: TideStation): TagValue; pick(s: TideStation): void }) {
  let tags: { station: TideStation; marker: Marker; pill: HTMLElement }[] = [];
  const pen = document.createElement('canvas').getContext('2d')!;
  const wide = (name: string, v: TagValue) => {
    pen.font = canvasFont(700, 14);
    const chip = pen.measureText(v.text).width + 16;
    pen.font = canvasFont(600, 14, 'body');
    return chip + pen.measureText(name).width + 28;
  };
  const clear = () => { tags.forEach((t) => t.marker.remove()); tags = []; document.body.dataset.tideMarks = '0'; };
  function make(station: TideStation) {
    const root = el('div', 'pin peak-tag'), pill = el('button', 'peak-label');
    root.append(pill, el('span', 'pin-dot'));
    pill.addEventListener('click', (e) => { e.stopPropagation(); opts.pick(station); });
    return { station, pill, marker: new maplibregl.Marker({ element: root, anchor: 'center' }).setLngLat([station.lon, station.lat]).addTo(map) };
  }
  function say(t: (typeof tags)[number]) {
    const v = opts.value(t.station);
    t.pill.replaceChildren(valueChip(v), el('span', 'pin-name', t.station.name));
    t.pill.setAttribute('aria-label', `${t.station.name}: ${v.text}`);
  }
  return {
    clear,
    /** The same stations say their new values. */
    values() { tags.forEach(say); },
    /** Which stations wear a tag, for where the map is now. */
    choose(stations: readonly TideStation[]) {
      const z = map.getZoom();
      if (z < FROM || z > TO) { clear(); return; }
      const { area, taken } = roomForTags(), measured = gaugeBoxes(), c = map.getCenter(), left = new Map<TideStation, number>();
      taken.push(...measured.map((m) => m.box));
      const chosen = pickMarks(stations, { lat: c.lat, lon: c.lng }, (s) => {
        if (left.size >= MOST) return false;
        const at = map.project([s.lon, s.lat]);
        if (measured.some((m) => Math.hypot(m.x - at.x, m.y - at.y) < SAME_PX)) return false;
        if (at.x < area.x0 || at.x > area.x1) return false;
        const box: Box | null = roomFor(at, wide(s.name, opts.value(s)), TALL, area, taken, GAP);
        if (!box) return false;
        taken.push(box);
        left.set(s, box.x0 - at.x);
        return true;
      });
      for (const t of tags) if (!chosen.includes(t.station)) t.marker.remove();
      tags = chosen.map((s) => {
        const t = tags.find((x) => x.station === s) ?? make(s);
        t.pill.style.left = `${Math.round(left.get(s)! + 8)}px`;
        say(t);
        return t;
      });
      document.body.dataset.tideMarks = String(tags.length);
    },
  };
}
