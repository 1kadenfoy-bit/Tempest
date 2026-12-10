// Where the sun is (Maps section): plain astronomy from the date, time and place,
// with no map and no browser, so it runs in unit tests. app/map/sun.ts lights the
// map from it; app/map/night.ts darkens the night side of the globe.
//
// The formulas are the usual low-precision ones (about a hundredth of a degree in
// declination), far finer than anything the map can show.
import { stopwatch } from '../../core/perf/stopwatch';

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2_440_588;
const J2000 = 2_451_545;

/** The sun's declination and its hour angle at Greenwich (both in radians) at a moment. */
export function sunAngles(date: Date): { dec: number; gha: number } {
  const d = date.getTime() / DAY_MS - 0.5 + J1970 - J2000;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const e = RAD * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  return { dec, gha: RAD * (280.16 + 360.9856235 * d) - ra };
}

/** Where the sun is: azimuth in degrees clockwise from north, altitude in degrees above the horizon (below zero is night). */
export function sunPosition(date: Date, lat: number, lng: number): { azimuth: number; altitude: number } {
  const { dec, gha } = sunAngles(date);
  const phi = lat * RAD;
  const H = gha + lng * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const fromSouth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { azimuth: (((fromSouth / RAD + 180) % 360) + 360) % 360, altitude: altitude / RAD };
}

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

/** How dark the night wash is, 0 (day) to 1 (full night): dusk starts at 6° above the horizon and the dark is full at 12° below. */
export function nightAmount(altitudeDeg: number): number {
  return smooth((6 - altitudeDeg) / 18);
}

/** The edge of the flat (Web Mercator) world, as MapLibre draws it: about 85.05° north and south. */
export const MERCATOR_LAT = 85.0511287798066;

/**
 * The night over the whole world at a moment: for each cell of a grid laid on the
 * flat (Web Mercator) world, west to east from 180° W and north to south from
 * 85.05° N, how dark the night is there, 0 (day) to 255 (full night), by
 * `nightAmount` of the sun's height at the cell's middle. Its edge is the real
 * line between day and night (with the dusk band around it).
 */
function nightGridUntimed(date: Date, width: number, height: number): Uint8ClampedArray {
  const { dec, gha } = sunAngles(date);
  const sinDec = Math.sin(dec), cosDec = Math.cos(dec);
  // The sun's height is asin(sin(lat) sin(dec) + cos(lat) cos(dec) cos(hour angle)):
  // the hour angle depends on the column only and the latitude on the row only.
  const cosH = new Float64Array(width);
  for (let x = 0; x < width; x++) cosH[x] = Math.cos(gha + ((x + 0.5) / width * 360 - 180) * RAD);
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / height)));
    const a = Math.sin(lat) * sinDec, b = Math.cos(lat) * cosDec;
    for (let x = 0; x < width; x++) {
      const alt = Math.asin(Math.max(-1, Math.min(1, a + b * cosH[x]!))) / RAD;
      out[y * width + x] = Math.round(nightAmount(alt) * 255);
    }
  }
  return out;
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const nightGrid = stopwatch.timed('Night side: work out', nightGridUntimed);
