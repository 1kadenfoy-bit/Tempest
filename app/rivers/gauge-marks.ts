// The river gauges on the map, marked as weather stations are (Kaden, Dec 26
// 2026): on the Rivers layer always, coloured by how high each river stands,
// with its level, and an arrow where the flow rises or falls; over the other
// layers when the map options' switch is on, as measured. A moved map keeps
// the marks it has.
import '../stations/stations.css';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import tokens from '../../design/tokens.json';
import { changeColour, inkOn, placeColour } from '../../core/rivers/colours';
import { HOUR, lineAt, type RiverGauge } from '../../core/rivers/gauges';
import { riversState } from '../../core/rivers/state';
import { formatChange, formatFlow, formatWaterNumber, unitLabel } from '../../core/units/format';
import { changesNow, HIGH_ZERO, placesNow } from '../../layers/rivers';
import { maplibregl } from '../map/maplibre';

const FROM_ZOOM = 5, MOST = 45;
/** A change of flow under this (%) in a day is no change to draw. */
const STEADY = 5;
/** Marks may stand this far (points) outside the screen, so a small move shows them at once. */
const OUTSIDE = 60;
/** The label's size: its letters, its ends, and its height with room. */
const LETTER = 7.4, ENDS = 28, TALL = 26, DOT = 10;
const ARROW = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1 10 10 6 8 2 10z" fill="currentColor"/></svg>';

export interface MarksOptions { open(index: number, el: HTMLElement): void; pinned(): number | null; pin(): { lat: number; lon: number } | null }
interface Mark { el: HTMLButtonElement; marker: Marker }

export function setupGaugeMarks(map: MapLibreMap, opts: MarksOptions) {
  const marks = new Map<number, Mark>();
  let coloured = false;

  function say(i: number, g: RiverGauge, t: number): { text: string; spoken: string; color: string | null; ink: string; arrow: 'up' | 'down' | null } | null {
    const st = riversState(), line = st.lines[i];
    if (!line || !Number.isFinite(line.read)) return null;
    const when = coloured ? t : line.read * HOUR, level = lineAt(line, 'level', when), q = lineAt(line, 'flow', when), change = coloured && g.pct ? changesNow(t)[i]! : NaN, place = coloured ? placesNow(t)[i]! : NaN, byChange = st.shown === 'change' && coloured;
    if (!Number.isFinite(level) && !Number.isFinite(q) && !Number.isFinite(place)) return null;
    const value = Number.isFinite(level) && level < HIGH_ZERO ? `${formatWaterNumber(level)} ${unitLabel('elevation')}` : Number.isFinite(q) ? formatFlow(q) : '';
    const text = byChange ? (Number.isFinite(change) ? formatChange(change) : '') : value, shownBy = byChange ? change : place;
    return {
      text, spoken: `${g.name} ${g.spot}${text ? `, ${text}` : ''}`,
      color: Number.isFinite(shownBy) ? (byChange ? changeColour(change) : placeColour(place)) : null,
      ink: Number.isFinite(shownBy) && inkOn(byChange ? 'change' : 'place', shownBy) === 'light' ? tokens.color['on-fill'].dark : tokens.color['on-data'].dark,
      arrow: change > STEADY ? 'up' : change < -STEADY ? 'down' : null,
    };
  }

  function make(i: number, g: RiverGauge): Mark {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'station-marker river-gauge';
    el.dataset.gauge = g.id;
    // Its window stands on the bottom edge, as a weather station's (Kaden, Dec 3).
    el.dataset.panelAnchor = 'bottom';
    el.innerHTML = '<span class="station-dot"></span><span class="station-value"></span>';
    el.addEventListener('click', (e) => { e.stopPropagation(); opts.open(i, el); });
    return { el, marker: new maplibregl.Marker({ element: el, anchor: 'center', opacityWhenCovered: 0 }).setLngLat([g.lon, g.lat]).addTo(map) };
  }

  const clear = () => { for (const m of marks.values()) m.marker.remove(); marks.clear(); };

  /** Which gauges stand on the map now, and what each says: the largest rivers first, each with room for its words. */
  function draw(shown: boolean, colour: boolean, t: number): void {
    coloured = colour;
    const { gauges, lines } = riversState();
    if (!shown || map.getZoom() < FROM_ZOOM || !lines.length) { clear(); document.body.dataset.gauges = shown && !lines.length ? 'loading' : shown ? 'zoomed-out' : 'off'; return; }
    const { clientWidth: w, clientHeight: h } = map.getContainer(), pin = opts.pinned(), taken: { x0: number; x1: number; y: number }[] = [], keep = new Set<number>();
    const bounds = map.getBounds(), pad = 0.3 * Math.max(bounds.getEast() - bounds.getWest(), bounds.getNorth() - bounds.getSouth());
    const near = gauges.map((g, i) => ({ g, i })).filter(({ g, i }) => i !== pin && g.lon > bounds.getWest() - pad && g.lon < bounds.getEast() + pad && g.lat > bounds.getSouth() - pad && g.lat < bounds.getNorth() + pad)
      .sort((a, b) => Number(!!b.g.pct) - Number(!!a.g.pct) || (b.g.area ?? 0) - (a.g.area ?? 0));
    const stands = opts.pin();
    // The pin keeps its own place, and its label's.
    if (stands) { const p = map.project([stands.lon, stands.lat]); taken.push({ x0: p.x - 70, x1: p.x + 70, y: p.y - 34 }, { x0: p.x - 12, x1: p.x + 12, y: p.y }); }
    for (const { g, i } of near) {
      if (keep.size >= MOST) break;
      const p = map.project([g.lon, g.lat]);
      if (p.x < -OUTSIDE || p.y < -OUTSIDE || p.x > w + OUTSIDE || p.y > h + OUTSIDE) continue;
      const s = say(i, g, t);
      if (!s) continue;
      const wide = s.text ? s.text.length * LETTER + ENDS : DOT, left = p.x + wide > w && p.x <= w, box = { x0: left ? p.x - wide : p.x - DOT, x1: left ? p.x + DOT : p.x + wide, y: p.y };
      if (taken.some((b) => Math.abs(b.y - box.y) < TALL && box.x0 < b.x1 && b.x0 < box.x1)) continue;
      taken.push(box);
      keep.add(i);
      let m = marks.get(i);
      if (!m) { m = make(i, g); marks.set(i, m); }
      const dot = m.el.querySelector<HTMLElement>('.station-dot')!, value = m.el.querySelector<HTMLElement>('.station-value')!;
      m.el.dataset.arrow = String(!!s.arrow);
      m.el.dataset.left = String(left);
      m.el.dataset.coloured = String(!!s.color);
      m.el.setAttribute('aria-label', `River gauge ${s.spoken}${s.arrow ? `, ${s.arrow === 'up' ? 'rising' : 'falling'}` : ''}`);
      dot.style.background = s.color ?? '';
      dot.style.color = s.color ? s.ink : '';
      const arrow = s.arrow ?? '';
      if ((dot.dataset.arrow ?? '') !== arrow) { dot.dataset.arrow = arrow; dot.innerHTML = arrow ? ARROW : ''; }
      value.textContent = s.text;
      value.hidden = !s.text;
    }
    for (const [i, m] of marks) if (!keep.has(i)) { m.marker.remove(); marks.delete(i); }
    document.body.dataset.gauges = String(keep.size);
  }
  return { draw, clear };
}
