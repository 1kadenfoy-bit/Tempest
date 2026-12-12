// The grey map (Maps section, rules 14, 24 and 26; Dec 3): under any condition
// layer other than Map, the map itself turns grey, so the layer's colours are
// the only colour on screen and the gaps in its data show. Terrain colours,
// roads, labels, buildings and the satellite picture lose their colour; water
// keeps a little of its blue (a grey blue); the relief shading stays, in grey.
// The sun's night wash and the mountain shadows are not the map's own colours:
// they stay as they are, over the grey map and under the layer.
//
// The Map layer shows the map in its own colours. Nothing here touches a
// weather layer's colours.
//
// This replaced the ground veil (Nov 20 to Dec 3), which only quietened the
// terrain colours under a layer.
//
// The colour helpers are pure (unit tests); the map's own modules ask
// `greyMapOn()` when they build their paint.
import { mix } from './style-mix';

/** The look of a layer of the map only (Routes; once the Map layer, whose id it keeps): the map in its own colours. */
export const MAP_LAYER_ID = 'map';

/**
 * How much of the water's blue stays under a condition layer: enough to tell
 * water from land at a glance, little enough that it never reads as data.
 * A proposal for Kaden to judge.
 */
const WATER_BLUE = 0.35;

/** Is the map grey under this condition layer? Every layer but those of the map only (Routes). */
export const greyFor = (layerId: string): boolean => layerId !== MAP_LAYER_ID;

const clamp = (x: number) => Math.min(255, Math.max(0, Math.round(x)));
const hex2 = (n: number) => clamp(n).toString(16).padStart(2, '0');

/** A colour as red, green, blue (0 to 255) and opacity, or null when the text is not a colour this reads. */
export function parseColour(c: string): [number, number, number, number] | null {
  const s = c.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    const h = m[1]!;
    if (h.length === 3 || h.length === 4) {
      const v = [...h].map((x) => parseInt(x + x, 16));
      return [v[0]!, v[1]!, v[2]!, h.length === 4 ? v[3]! / 255 : 1];
    }
    if (h.length === 6 || h.length === 8) {
      const v = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16));
      return [v[0]!, v[1]!, v[2]!, h.length === 8 ? v[3]! / 255 : 1];
    }
    return null;
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }
  return null;
}

/** The same colour with its colour taken out: the grey of the same lightness (Rec. 709 weights), same opacity. */
export function greyOf(c: string): string {
  const p = parseColour(c);
  if (!p) return c;
  const [r, g, b, a] = p;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return a >= 1 ? `#${hex2(y)}${hex2(y)}${hex2(y)}` : `rgba(${clamp(y)}, ${clamp(y)}, ${clamp(y)}, ${+a.toFixed(3)})`;
}

/**
 * A paint value (or a layer's whole paint) with every colour in it turned grey,
 * wherever it sits (a plain colour, or inside a zoom curve or a match on the
 * feature's kind). Words that
 * are not colours (operators, property names, kinds) are left alone.
 */
export function greyPaint(value: unknown): unknown {
  if (typeof value === 'string') return parseColour(value) ? greyOf(value) : value;
  if (Array.isArray(value)) return value.map(greyPaint);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, greyPaint(v)]));
  return value;
}

/** RGBA pixels (an icon) with their colour taken out, the same weights as greyOf; opacity kept. */
export function greyPixels(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const y = clamp(0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!);
    out[i] = out[i + 1] = out[i + 2] = y;
    out[i + 3] = rgba[i + 3]!;
  }
  return out;
}

/** The water's grey blue under a condition layer: its grey, with a little of its blue kept. */
export function greyWater(blue: string): string {
  return mix(greyOf(blue), blue, WATER_BLUE);
}

// ---- What the map shows now -------------------------------------------------

/**
 * How much of the map a weather layer colours, 0 to 1. Temperature, wind and air quality
 * colour everywhere; precipitation and radar only where it rains or snows. The glow
 * (app/map/bloom.ts) is softened by it. Kept from the ground veil.
 */
const COVER: Record<string, number> = { temperature: 1, wind: 1, 'air-quality': 1, precipitation: 0.45, radar: 0.45 };

let layerId = '';
let grey = false;
const listeners = new Set<() => void>();

/** How much of the map the weather layer now shown colours, 0 to 1 (the bloom reads it). */
export function weatherCover(id: string = layerId): number {
  return COVER[id] ?? 0;
}

/** Called whenever the condition layer shown changes. */
export function onWeatherCover(fn: () => void): void { listeners.add(fn); }

/** True while the map is grey (a condition layer other than Map is shown). Pages without layers (the test pages) keep the map's colours. */
export const greyMapOn = (): boolean => grey;

/**
 * The condition layer now shown, by id. Returns true when the map turned grey
 * or back, so the caller redraws the map's colours. Cheap to call again.
 */
export function setMapLayer(id: string): boolean {
  const before = grey;
  const changed = id !== layerId;
  layerId = id;
  grey = id !== '' && greyFor(id);
  if (changed) for (const fn of listeners) fn();
  return grey !== before;
}

