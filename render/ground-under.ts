// The place under a point of the screen, for asking about many points at once.
// The map library's own answer follows the line of sight down to the 3D ground
// in 256 steps (zoomed out, on the globe), about 0.1 ms a point: the wind
// streaks and the list of what is in view ask for hundreds to thousands, and
// stopped the map for up to 0.25 s (Kaden's recording, Dec 31). This asks for
// the place on the bare globe instead, and moves the point by how far the
// ground's height there shifts it on screen.
import type { LngLat, Map as MapLibreMap } from 'maplibre-gl';

type Point = { x: number; y: number };
/** The map library's camera (6.18). A later version that names it otherwise gives its own, slower answer. */
type Inner = { _camera?: { transform?: { screenPointToLocation?(p: Point): LngLat | undefined } } };

/** Looks at the ground's height: the second finds it within a point or two of the screen. */
const LOOKS = 2;

/** For a map that looks down (under core/geo/leaning-view's LEANING), as the camera stands now. */
export function groundUnder(map: MapLibreMap): (x: number, y: number) => { lng: number; lat: number } {
  const camera = (map as unknown as Inner)._camera?.transform;
  if (!camera?.screenPointToLocation || !map.getTerrain()) return (x, y) => map.unproject([x, y]);
  return (x, y) => {
    let at = camera.screenPointToLocation!({ x, y }), px = x, py = y;
    for (let k = 0; at && k < LOOKS; k++) {
      const seen = map.project(at);
      px += x - seen.x; py += y - seen.y;
      const next = camera.screenPointToLocation!({ x: px, y: py });
      if (!next || !Number.isFinite(next.lng)) break;
      at = next;
    }
    return at ?? map.unproject([x, y]);
  };
}
