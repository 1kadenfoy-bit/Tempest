// The currents as the moving streaks read them (app/effects): even steps of
// the map over the view, still where there is no water.
import { latOf, mercX, mercY } from '../../core/geo/mercator';
import type { BBox } from '../../core/geo/grid-request';
import type { Currents } from '../../core/tide/currents';
import type { MercatorWind } from '../map/wind-field';

/** What a streak shows for each metre a second, as km/h of wind (28 for each knot): water is slow, and must still be seen to move. */
const STREAK = 28 * 1.943844;
const SIZE = 96;

export function streaks(parts: readonly Currents[], [w, s, e, n]: BBox): MercatorWind {
  const x0 = mercX(w), x1 = mercX(e), y0 = mercY(n), y1 = mercY(s), u = new Float32Array(SIZE * SIZE), v = new Float32Array(SIZE * SIZE);
  let su = 0, sv = 0, ss = 0, k = 0;
  for (let r = 0; r < SIZE; r++) for (let q = 0; q < SIZE; q++) {
    const lon = w + (q / (SIZE - 1)) * (e - w), lat = latOf(y0 + (r / (SIZE - 1)) * (y1 - y0));
    for (const c of parts) {
      const i = Math.floor(((lon - c.bbox[0]) / (c.bbox[2] - c.bbox[0])) * c.nx), j = Math.floor(((lat - c.bbox[1]) / (c.bbox[3] - c.bbox[1])) * c.ny);
      if (i < 0 || j < 0 || i >= c.nx || j >= c.ny) continue;
      const a = c.east[j * c.nx + i]! * STREAK, b = c.north[j * c.nx + i]! * STREAK;
      if (!Number.isFinite(a) || !Number.isFinite(b)) break;
      u[r * SIZE + q] = a; v[r * SIZE + q] = b;
      su += a; sv += b; ss += Math.hypot(a, b); k++;
      break;
    }
  }
  return { x0, y0, x1, y1, cols: SIZE, rows: SIZE, u, v, meanKmh: k ? ss / k : 0, meanFromDeg: ((Math.atan2(-su, -sv) * 180) / Math.PI + 360) % 360 };
}
