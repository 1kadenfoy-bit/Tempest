// How the wind is shaped on top of its base wind: sped up, blocked and turned
// by the hills, made patchy, and with gusts carried along. The app lays it
// over the forecast's wind (app/effects/index.ts); the effects lab lays it over
// a made-up steady wind (app/effects-lab/synthetic-wind.ts). It lived in the
// lab until Dec 11, 2026; the app no longer imports from the lab.
import type { HeightGrid } from '../../render/effects/height-grid';
import type { WindFn } from '../../render/effects/particles';

/** How the wind is shaped on top of its base: by the hills, patchiness and gusts. */
export interface WindShape {
  /** 0 to 1: how much hills speed up, block and turn the wind. */
  terrain: number;
  /** 0 to 1: how much the speed and direction vary from place to place. */
  gusty: number;
  /** 0 to 1: how strong the gusts are (little pockets of faster wind carried along by the wind). */
  gust: number;
  /** Size of a gust, 1 being about two kilometres long. */
  gustSize: number;
}

/** What the moving picture tells the wind (the app's streaks, or the effects lab). */
export interface WindClock {
  /** Seconds, always counting up. */
  seconds: () => number;
  /** How far the streaks have been carried over the ground so far (metres, always counting up), so gusts ride along with them. */
  carriedM: () => number;
  /** The way the wind blows on average over the view: a unit vector, east and north. The gusts lie along it. */
  towards: () => readonly [east: number, north: number];
}

/**
 * The clock for a view with this average wind (km/h, and where it comes from
 * in degrees). `mpsPerKmh` is how fast the streaks cross the ground now for
 * each km/h; the distance adds up as it changes, so zooming changes the
 * gusts' pace and never makes them jump.
 */
export function windClock(kmh: () => number, fromDeg: () => number, mpsPerKmh: () => number, seconds = () => performance.now() / 1000): WindClock {
  let last = seconds(), carried = 0;
  const way: [number, number] = [0, 0];
  return {
    seconds,
    carriedM() {
      const now = seconds();
      if (now !== last) { carried += kmh() * mpsPerKmh() * Math.min(0.12, now - last); last = now; }
      return carried;
    },
    towards() {
      const from = (fromDeg() * Math.PI) / 180;
      way[0] = -Math.sin(from); way[1] = -Math.cos(from);
      return way;
    },
  };
}

const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

/** Metres of height per metre of ground a slope counts as "steep" at. */
const STEEP = 0.5;

/**
 * The wind `base` gives (east and north parts, km/h), sped up, blocked and
 * turned by the hills, made patchy, and with gusts carried along it.
 */
export function shapeWind(base: WindFn, p: () => WindShape, grid: HeightGrid, metresPerUnit: () => number, clock: WindClock): WindFn {
  return (x, y, out) => {
    const { terrain, gusty, gust, gustSize } = p();
    base(x, y, out);
    let u = out[0]!, v = out[1]!;
    const h = grid.slope(x, y);
    const m = metresPerUnit();
    if (terrain > 0) {
      // Higher ground is windier.
      const up = 1 + terrain * 0.7 * Math.min(1.2, h / 2000);
      u *= up; v *= up;
      // Ground slope as metres per metre, east and north (mercator y grows south).
      const gE = grid.gx / m, gN = -grid.gy / m;
      const steep = Math.hypot(gE, gN);
      if (steep > 0.02) {
        const nE = gE / steep, nN = gN / steep;
        const into = u * nE + v * nN; // positive: flowing uphill
        if (into > 0) {
          const k = terrain * Math.min(1, steep / STEEP);
          // Blocked flow slides sideways along the slope, on the side it already leans.
          const tE = -nN, tN = nE;
          // Turning over smoothly where the wind meets the slope head on, so neighbours do not part suddenly.
          const along = u * tE + v * tN;
          const side = Math.max(-1, Math.min(1, along / (0.3 * into)));
          u += -k * 0.75 * into * nE + k * 0.55 * into * side * tE;
          v += -k * 0.75 * into * nN + k * 0.55 * into * side * tN;
        }
      }
    }
    if (gusty > 0) {
      // Slow patchiness in place, fixed in time so the pattern holds still while the particles move through it.
      const a = Math.sin(x * 9000 + y * 5300) * Math.cos(y * 7700 - x * 3100);
      const turn = a * gusty * 0.25;
      const c = Math.cos(turn), s = Math.sin(turn);
      const k = 1 + gusty * 0.35 * Math.sin(x * 4100 - y * 6200);
      const nu = (u * c - v * s) * k, nv = (u * s + v * c) * k;
      u = nu; v = nv;
    }
    if (gust > 0) {
      // Gusts: pockets of faster wind, longer than they are wide, drifting downwind with the particles.
      // Along-wind and across-wind distance in metres, in a frame that moves with the wind. One direction for the
      // whole view: counted along each streak's own, a hair's turn would land it in another gust altogether.
      const [east, north] = clock.towards();
      const dx = east, dy = -north; // mercator y grows south
      const s0 = (x * dx + y * dy) * m - clock.carriedM();
      const q0 = (-x * dy + y * dx) * m;
      const t = clock.seconds();
      const ls = 2000 * gustSize, lq = 900 * gustSize;
      const a = Math.sin(TAU * (s0 / ls) + 1.7 * Math.sin(TAU * (q0 / lq) * 0.6));
      const b = Math.sin(TAU * (q0 / lq) + 0.9 * Math.sin(TAU * (s0 / ls) * 0.45 + 1.3 + t * 0.12));
      const g = smoothstep(0.3, 0.85, a * b) * gust;
      // Faster, and swerving a little as it comes through.
      const swerve = g * 0.2 * Math.sin(TAU * (q0 / lq) + 0.5);
      const c = Math.cos(swerve), sn = Math.sin(swerve);
      const k = 1 + 0.9 * g;
      const nu = (u * c - v * sn) * k, nv = (u * sn + v * c) * k;
      u = nu; v = nv;
    }
    out[0] = u; out[1] = v;
  };
}
