// Which condition layer is drawn over the map (Maps section), for the two parts
// of the map that ask: the glow, softer under a layer that colours everything
// (app/map/bloom.ts), and the satellite picture, shown only where no weather
// covers the ground (app/map/map-settings.ts).
//
// The map itself keeps its own colours under every layer (maps rule 14).

/** The Map layer's id: a phone that last showed it opens on the trails (app/main.ts). */
export const MAP_LAYER_ID = 'map';

/**
 * How much of the map a weather layer colours, 0 to 1. Temperature, wind and air quality
 * colour everywhere; precipitation and radar only where it rains or snows.
 */
const COVER: Record<string, number> = { temperature: 1, wind: 1, 'air-quality': 1, precipitation: 0.45, radar: 0.45 };

let layerId = '';
let alone = false;
const listeners = new Set<() => void>();

/** How much of the map the weather layer now shown colours, 0 to 1 (the bloom reads it). */
export function weatherCover(id: string = layerId): number {
  return COVER[id] ?? 0;
}

/** Called whenever the condition layer shown changes. */
export function onWeatherCover(fn: () => void): void { listeners.add(fn); }

/** True while the layer shown is of the map only (the trails): nothing covers the ground. Pages without layers (the test pages) count as alone. */
export const mapAlone = (): boolean => alone || layerId === '';

/**
 * The condition layer now shown, and whether it is of the map only. Returns true when the
 * map went under a layer or came out from one, so the caller redraws what depends on it.
 */
export function setMapLayer(id: string, mapOnly: boolean): boolean {
  const before = mapAlone();
  const changed = id !== layerId;
  layerId = id;
  alone = mapOnly;
  if (changed) for (const fn of listeners) fn();
  return mapAlone() !== before;
}
