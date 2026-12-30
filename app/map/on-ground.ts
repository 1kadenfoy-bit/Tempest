// Keeps a mark (the pin, its sun and moon rays) on the raised ground while the ground changes under it (Maps section).
//
// The map library puts a mark on the ground when the map moves or comes to rest. Finer heights often arrive after
// that, with the map standing still: the ground then rises or sinks under the mark, which stayed where it was until
// the next pan, floating or a little off its spot. And with weather moving on it the map never comes to rest
// (Kaden, Dec 27 2026: "pin locations seem to not look correctly located when placed").
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';

/** How far a mark may stand from its spot before it is put back (px). */
const OFF_PX = 0.5;

/** Puts the mark back on its spot in the frame the ground changes. While the map moves, the library does it. */
export function keepOnGround(map: MapLibreMap, marker: Marker): void {
  /** Where the mark was last put, on screen; null after the map moved. */
  let put: { x: number; y: number } | null = null;
  map.on('move', () => { put = null; });
  map.on('render', () => {
    if (!map.getTerrain() || map.isMoving() || !marker.getElement().isConnected) return;
    const spot = marker.getLngLat(), at = map.project(spot);
    if (put && Math.abs(at.x - put.x) < OFF_PX && Math.abs(at.y - put.y) < OFF_PX) return;
    put = { x: at.x, y: at.y };
    marker.setLngLat(spot);
  });
}
