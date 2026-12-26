// The peaks in view, each named with its own value (Maps section): a tag like
// the pin's over up to three summits, the ones that stand out most, on the
// layers whose value depends on height. The value is read from what the map's
// colours were drawn from (app/weather/at-place.ts), so it costs no request.
// A tap on a tag puts the pin there.
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { canvasFont, el } from '../shell/dom';
import { valueChip, type TagValue } from '../shell/map-tag';
import { MAP_EDGE } from '../shell/pin';
import { formatElevation } from '../../core/units/format';
import { metresApart, roomFor, standingOut, type Box } from '../../core/geo/tags';
import { maplibregl } from './maplibre';
import { peaksHeld, type PeakInView } from './places';

/** How many peaks wear a tag at once: enough to compare, few enough to see the mountains. */
const MOST = 3;
/** A tag's height with its stalk, and the least space between two (px). */
export const TAG_TALL = 58;
const GAP = 6;
/** The height of the lowest button above the card (px, --thumb). */
const THUMB = 56;
/** A name on the map to keep clear of: its text's size, and where it breaks into another line (px). */
const NAME_TEXT = 13, NAME_WIDE = 104;
/** Closer to the pin than this, the pin's own tag names the peak (m). */
const PIN_HAS_IT = 250;
/** A peak is seen when the ground at its spot on the picture is its own: this near it (m), or this share of its distance. */
const SEEN = 250, SEEN_SHARE = 0.05;
/** After a move: once the picture has settled, and again when the far ground has come in (ms). */
const SETTLE = [350, 2500];

export interface PeakOptions {
  /** The layer's value at a peak, or null where it has none: then the map names the peak as usual. */
  value(p: { lng: number; lat: number; height: number }): TagValue | null;
  pin(): { lng: number; lat: number } | null;
  /** Names on the map that open something when tapped: a tag never stands on one, or it would take the tap. */
  keepClear(): { name: string; lng: number; lat: number }[];
  pick(p: { lng: number; lat: number; name: string }): void;
  /** Tags that go before the peaks' (a cornice's warning): puts them on the map, and says what room they took. */
  first(): Box[];
}

interface Tag { peak: PeakInView; marker: Marker; pill: HTMLElement }

/**
 * The part of the map free for tags: under what hangs from the layer pill, over the row of the lowest button above the
 * card. And what stands in it already: the pin's own tag, and the buttons at the right (locate, and a layer's own switches over it).
 */
export function roomForTags(): { area: Box; taken: Box[] } {
  const under = ['.topbar', '.under-pill'].map((s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? 0);
  const buttons = document.querySelector('.thumbs')?.getBoundingClientRect().bottom ?? innerHeight;
  const own = document.querySelector('.pin-readout')?.getBoundingClientRect();
  const taken: Box[] = own?.width ? [{ x0: own.left, y0: own.top, x1: own.right, y1: own.bottom + 26 }] : [];
  for (const b of document.querySelectorAll('.thumbs :is(.map-switch, .thumb)')) {
    const r = b.getBoundingClientRect();
    if (r.width) taken.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
  }
  return { area: { x0: GAP, y0: Math.max(...under) + GAP, x1: innerWidth - MAP_EDGE, y1: buttons - THUMB - 12 }, taken };
}

export function setupPeaks(map: MapLibreMap, opts: PeakOptions) {
  let tags: Tag[] = [];
  let timers: number[] = [];
  /** The view, the pin or the ground changed since the tags were last chosen. */
  let stale = true;
  const pen = document.createElement('canvas').getContext('2d')!;
  /** How wide a tag comes out, before it is made. */
  const wide = (p: PeakInView, v: TagValue) => {
    pen.font = canvasFont(700, 14);
    const chip = pen.measureText(v.text).width + 16;
    pen.font = canvasFont(600, 14, 'body');
    return chip + pen.measureText(p.name).width + 28;
  };

  const mark = (p: PeakInView, tagged: boolean) => { if (map.getSource(p.ref.source)) map.setFeatureState(p.ref, { tagged }); };
  const drop = (t: Tag) => { t.marker.remove(); mark(t.peak, false); };

  function choose() {
    stale = false;
    const pin = opts.pin();
    const { area, taken } = roomForTags();
    taken.push(...opts.first());
    pen.font = canvasFont(500, NAME_TEXT, 'body');
    for (const n of opts.keepClear()) {
      const at = map.project([n.lng, n.lat]), long = pen.measureText(n.name).width;
      const half = Math.min(long, NAME_WIDE) / 2 + 4, tall = (Math.ceil(long / NAME_WIDE) * NAME_TEXT * 1.2) / 2 + 4;
      taken.push({ x0: at.x - half, y0: at.y - tall, x1: at.x + half, y1: at.y + tall });
    }
    const far = (p: PeakInView) => (pin ? metresApart(pin, p) : 0);
    const inView = (p: PeakInView) => p.x > area.x0 && p.x < area.x1 && p.y - TAG_TALL > area.y0 && p.y < area.y1 && far(p) > PIN_HAS_IT;
    const seen = (p: PeakInView) => metresApart(map.unproject([p.x, p.y]), p) < Math.max(SEEN, SEEN_SHARE * far(p));
    const next: { peak: PeakInView; value: TagValue; left: number }[] = [];
    for (const peak of standingOut(peaksHeld(map), pin)) {
      if (next.length === MOST) break;
      if (!inView(peak) || !seen(peak)) continue;
      const value = opts.value(peak);
      if (!value) continue;
      const box = roomFor({ x: peak.x, y: peak.y }, wide(peak, value), TAG_TALL, area, taken, GAP);
      if (!box) continue;
      taken.push(box);
      next.push({ peak, value, left: box.x0 - peak.x });
    }
    const same = (a: PeakInView, b: PeakInView) => a.name === b.name && a.lng === b.lng && a.lat === b.lat;
    for (const t of tags) if (!next.some((n) => same(n.peak, t.peak))) drop(t);
    tags = next.map(({ peak, value, left }) => {
      const t = tags.find((k) => same(k.peak, peak)) ?? make(peak);
      t.pill.style.left = `${Math.round(left + 8)}px`;
      say(t, value);
      return t;
    });
    document.body.dataset.peakTags = String(tags.length);
  }

  function make(peak: PeakInView): Tag {
    const root = el('div', 'pin peak-tag');
    const pill = el('button', 'peak-label');
    root.append(pill, el('span', 'pin-dot'));
    const marker = new maplibregl.Marker({ element: root, anchor: 'center' }).setLngLat([peak.lng, peak.lat]).addTo(map);
    mark(peak, true);
    return { peak, marker, pill };
  }

  function say(t: Tag, v: TagValue) {
    t.pill.replaceChildren(valueChip(v), el('span', 'pin-name', t.peak.name));
    t.pill.setAttribute('aria-label', `${t.peak.name}, ${formatElevation(t.peak.height)}: ${v.text}`);
  }

  const clear = () => { tags.forEach(drop); tags = []; document.body.dataset.peakTags = '0'; };
  const soon = () => { stale = true; timers.forEach(clearTimeout); timers = SETTLE.map((ms) => window.setTimeout(() => { if (!map.isMoving()) { choose(); stale = ms !== SETTLE.at(-1); } }, ms)); };
  map.on('moveend', soon);
  map.on('idle', () => { if (stale) choose(); });

  return {
    /** The weather on the map changed: the same peaks say their new values; none on a layer that has none for them. */
    weather() {
      const values = tags.map((t) => opts.value(t.peak));
      if (values.every((v): v is TagValue => v !== null) && tags.length) tags.forEach((t, k) => say(t, values[k]!));
      else { clear(); soon(); }
    },
    /** The pin moved: a tag may be in the way of its label, or be the pin's own peak. */
    again: soon,
    /** A tap that landed on a tag puts the pin on its peak. */
    hit(target: EventTarget | null): boolean {
      const t = target instanceof Node ? tags.find((x) => x.marker.getElement().contains(target)) : undefined;
      if (t) opts.pick({ lng: t.peak.lng, lat: t.peak.lat, name: t.peak.name });
      return Boolean(t);
    },
  };
}
