// The height tag (Maps section): a ruler down the map's right side, from the
// lowest ground around the pin to the highest, on the layers whose value
// depends on height. Its tag stands at the height the weather is read at. Drag
// it, or tap the ruler, for the same place higher or lower; tap the tag to come
// back to the ground. Moving the pin comes back to the ground too
// (app/shell/pin.ts keeps the height).
import { lowestHighest, railFor, railHeight, railMarks, railShare, type Rail } from '../../core/geo/height-rail';
import { mercX, mercY } from '../../core/geo/mercator';
import { formatDegrees, formatElevation, unitSystem } from '../../core/units/format';
import { el } from '../shell/dom';
import { elevationMosaic } from './elevation';

/** The ground counted as around the pin: this far each way (km). */
const AROUND_KM = 6;
/** Heights are picked in steps this long: 10 m, or 50 ft where heights are in feet. */
const stepOf = () => (unitSystem() === 'imperial' ? 15.24 : 10);
/** Let go this near the ground, the tag goes back to it (px). */
const GROUND_REACH = 7;
/** A finger that moved less than this tapped (px). */
const TAP = 5;
/** Shorter than this there is no room to pick a height (px). */
const LEAST_ROOM = 100;

export interface HeightRailOptions {
  /** The pin: where it stands, its ground, and the height picked over it (null at the ground). */
  pin(): { lng: number; lat: number; ground: number | null; picked: number | null } | null;
  /** Whether the layer shown has other heights to offer. */
  offered(): boolean;
  pick(height: number | null): void;
  /** The height 0 °C stands at now, or null. */
  zero(): number | null;
}

export function setupHeightRail(root: HTMLElement, opts: HeightRailOptions) {
  const track = el('div', 'rail-track');
  const zero = el('span', 'rail-zero');
  const tag = el('div', 'rail-tag');
  tag.setAttribute('role', 'slider');
  tag.setAttribute('aria-label', 'Height of the weather over the pin');
  tag.setAttribute('aria-orientation', 'vertical');
  tag.tabIndex = 0;
  const marks = el('div', 'rail-marks');
  marks.append(zero, tag);
  root.append(track, marks);

  let rail: Rail | null = null;
  /** The place the ruler was made for. */
  let place = '';

  const across = (r: Rail, height: number) => `${(100 * (1 - railShare(r, height))).toFixed(2)}%`;

  /** The ruler for the pin's place: its ends come from the ground around it, once that is read. */
  async function measure(lng: number, lat: number, ground: number) {
    const dLat = AROUND_KM / 111.32, dLng = dLat / Math.cos((lat * Math.PI) / 180);
    const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
    if (key === place) return;
    place = key;
    rail = null;
    const m = await elevationMosaic([lng - dLng, lat - dLat, lng + dLng, lat + dLat], 10).catch(() => null);
    if (key !== place) return;
    const [x0, y0, x1, y1] = m?.merc ?? [0, 0, 1, 1];
    const px = (x: number) => ((x - x0) / (x1 - x0)) * (m?.width ?? 0), py = (y: number) => ((y - y0) / (y1 - y0)) * (m?.height ?? 0);
    const ends = m && lowestHighest(m, { x0: px(mercX(lng - dLng)), y0: py(mercY(lat + dLat)), x1: px(mercX(lng + dLng)), y1: py(mercY(lat - dLat)) });
    rail = railFor(ground, ends?.[0] ?? ground, ends?.[1] ?? ground);
    track.replaceChildren(...railMarks(rail).map((h) => { const t = el('span'); t.style.top = across(rail!, h); return t; }));
    draw();
  }

  function draw() {
    const p = opts.pin();
    const on = Boolean(p && p.ground !== null && opts.offered());
    if (on) void measure(p!.lng, p!.lat, p!.ground!);
    root.hidden = !on || !rail;
    if (!on || !rail) return;
    const height = p!.picked ?? p!.ground!;
    const words = formatElevation(height);
    if (tag.textContent !== words) tag.textContent = words;
    tag.style.top = across(rail, height);
    tag.dataset.picked = String(p!.picked !== null);
    tag.setAttribute('aria-valuemin', String(rail.low));
    tag.setAttribute('aria-valuemax', String(rail.high));
    tag.setAttribute('aria-valuenow', String(Math.round(height)));
    tag.setAttribute('aria-valuetext', p!.picked === null ? `${words}, at the ground` : words);
    const freezing = opts.zero();
    // Behind the tag it would only peek out.
    const under = freezing !== null && Math.abs(railShare(rail, freezing) - railShare(rail, height)) * marks.clientHeight < 28;
    zero.hidden = freezing === null || under || freezing < rail.low || freezing > rail.high;
    zero.textContent = formatDegrees(0, false);
    if (!zero.hidden) zero.style.top = across(rail, freezing!);
  }

  // One finger: on the tag it carries it along; anywhere else on the ruler the tag comes to the finger.
  let grab: { onTag: boolean; offset: number; y: number; moved: boolean } | null = null;
  let frame = 0;
  const heightUnder = (y: number) => {
    const box = track.getBoundingClientRect();
    return railHeight(rail!, 1 - (y - box.top) / box.height, stepOf());
  };
  root.addEventListener('pointerdown', (e) => {
    if (!rail) return;
    const onTag = tag.contains(e.target as Node);
    const box = tag.getBoundingClientRect();
    grab = { onTag, offset: onTag ? e.clientY - (box.top + box.height / 2) : 0, y: e.clientY, moved: false };
    root.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (!grab || !rail) return;
    if (!grab.moved && Math.abs(e.clientY - grab.y) < TAP) return;
    grab.moved = true;
    const y = e.clientY - grab.offset;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => opts.pick(heightUnder(y)));
  });
  const release = (e: PointerEvent) => {
    const g = grab, p = opts.pin();
    grab = null;
    if (!g || !rail || !p || p.ground === null || e.type === 'pointercancel') return;
    cancelAnimationFrame(frame);
    if (g.onTag && !g.moved) { opts.pick(null); return; }
    const picked = heightUnder(e.clientY - g.offset);
    const perPx = (rail.high - rail.low) / track.getBoundingClientRect().height;
    opts.pick(Math.abs(picked - p.ground) < GROUND_REACH * perPx ? null : picked);
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  tag.addEventListener('keydown', (e) => {
    const p = opts.pin();
    const by = { ArrowUp: 5, ArrowDown: -5 }[e.key];
    if (!rail || !p || p.ground === null) return;
    if (e.key === 'Home' || e.key === 'Escape') opts.pick(null);
    else if (by) opts.pick(Math.min(rail.high, Math.max(rail.low, Math.round(((p.picked ?? p.ground) + by * stepOf()) / stepOf()) * stepOf())));
    else return;
    e.preventDefault();
  });
  // Where the card leaves too little of the map, the ruler steps out.
  new ResizeObserver(() => { root.dataset.room = String(root.hidden || root.clientHeight >= LEAST_ROOM); }).observe(root);

  return { draw };
}
