// Which way the ground at a place faces, for the pin's avalanche band: the
// bands' heights depend on it (north faces lose their trees lower than south
// faces), and the map paints each slope the same way (core/avalanche/slopes.ts).
import { elevationAt } from '../map/elevation';
import { facingOf } from '../../core/avalanche/treeline';

/** About two terrain pixels at zoom 12: the slope the pin stands on, not the whole mountain. */
const STEP_M = 50;

/** Degrees from north (downhill), or null where the ground is flat or no heights are at hand. */
export async function facingAt(lng: number, lat: number): Promise<number | null> {
  const dLat = STEP_M / 111320, dLng = dLat / Math.cos((lat * Math.PI) / 180);
  try {
    const [e, w, n, s] = await Promise.all([elevationAt(lng + dLng, lat), elevationAt(lng - dLng, lat), elevationAt(lng, lat + dLat), elevationAt(lng, lat - dLat)]);
    return facingOf(e, w, n, s, STEP_M);
  } catch {
    return null;
  }
}
