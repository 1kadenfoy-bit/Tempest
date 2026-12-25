// What an hour's weather does to snow at a height (core/snow/budget.ts runs
// it): how much falls as snow and how dense, how soft the snow is, what melts
// it, what the wind can carry. Temperature, humidity and wind are read from
// the model's column at the height, as the Temperature and Wind layers do;
// amounts are the model's own.
import { PROFILE_LEVELS, type PointSeries } from '../vocabulary';
import { moistProfileAt } from '../temperature/profile';
import { sampleProfile } from '../temperature/toposcale';
import { wetBulb, wetBulbAt } from '../temperature/wet-bulb';
import { shareFromWetBulb } from '../precip/type';
import { terrainWind, toUV, windProfileAt } from '../wind/wind';
import { sunPosition } from '../sun/astro';
import { T, TERMS } from './budget';

/** Melt by warm air (mm of water an hour for each °C) and by sunlight (mm for each W/m² taken in), above 1 °C (Pellicciotti and others 2005). */
const BY_WARMTH = 0.05, BY_SUN = 0.0094;
/** Rain gives its warmth to the snow: mm melted for each mm of rain and °C (4.19 / 334). */
const BY_RAIN = 0.0125;
/** Cold snow is stiffer (Anderson 1976: 0.04 per °C). */
const STIFFER = 0.04;
/** Snow carried by wind u (m/s at 10 m) is u^3.8 / 233,847 kg past each metre in a second (Tabler). */
const CARRY = 233_847, CARRY_POWER = 3.8;
/** Under trees: the share of the open's wind and sunlight that reaches the snow. */
const WOODS_WIND = 0.05, WOODS_SUN = 0.35;
/** How the 2 m air changes with height where the model gives no column (°C per m). */
const LAPSE = 0.0065;
/** Clear-sky sunlight on flat ground: W/m² for the sun overhead; half of it where no forecast of sunshine is there. */
const CLEAR = 990, UNKNOWN_SKY = 0.5;
/** The share of sunlight that comes straight from the sun, so a slope can face it. */
const STRAIGHT = 0.7;
const HOUR = 3_600_000;

/** Density of new snow at an air temperature, kg/m³ (Hedstrom and Pomeroy 1998). */
export const freshDensity = (t: number): number => 67.92 + 51.25 * Math.exp(Math.min(t, 2) / 2.59);

/** The wind (m/s at 10 m) that starts to move snow at an air temperature (Li and Pomeroy 1997: dry snow, and wet from 0 °C). */
export const liftingWind = (t: number): number => (t > 0 ? 9.9 : 9.43 + 0.18 * t + 0.0033 * t * t);

/** Vapour pressure over a surface at t °C (hPa). */
const vapour = (t: number): number => 6.112 * Math.exp((17.62 * t) / (243.12 + t));

/** How open the ground is at a height: 0 in the forest, 1 above the trees. */
export function openness(z: number, bands: { valleyTop: number; alpineBottom: number }): number {
  const from = (bands.valleyTop + bands.alpineBottom) / 2;
  return Math.max(0, Math.min(1, (z - from) / (bands.alpineBottom - from)));
}

/** Sunshine (W/m², the hour before each time) as a forecast gives it. */
export interface Sunshine { times: Date[]; shortwave: number[] }

/** The hours each step of a series lasts. */
export function stepHours(s: PointSeries): Float32Array {
  return Float32Array.from(s.times, (t, i) => {
    const gap = i ? (t.getTime() - s.times[i - 1]!.getTime()) / HOUR : s.stepHours;
    return gap > 0 && gap <= 6 ? gap : s.stepHours;
  });
}

/** Sunlight on flat ground at each step (W/m²), from the forecast where it has the hour, else half a clear sky's. */
export function sunlight(s: PointSeries, sky: Sunshine | undefined): Float32Array {
  const known = new Map(sky?.times.map((t, i) => [t.getTime(), sky.shortwave[i]!]) ?? []);
  return Float32Array.from(s.times, (t) => {
    const w = known.get(t.getTime());
    if (w !== undefined && Number.isFinite(w)) return Math.max(0, w);
    const up = Math.sin((sunPosition(new Date(t.getTime() - HOUR / 2), s.lat, s.lon).altitude * Math.PI) / 180);
    return Math.max(0, CLEAR * up - 30) * UNKNOWN_SKY;
  });
}

/** What the sun's direction gives sloping ground at each step (see Hours in budget.ts). */
export function sunLean(times: readonly Date[], lat: number, lon: number): { sunE: Float32Array; sunN: Float32Array } {
  const sunE = new Float32Array(times.length), sunN = new Float32Array(times.length);
  times.forEach((t, i) => {
    const p = sunPosition(new Date(t.getTime() - HOUR / 2), lat, lon);
    const alt = (p.altitude * Math.PI) / 180, az = (p.azimuth * Math.PI) / 180;
    if (alt <= 0.02) return;
    const k = (STRAIGHT * Math.cos(alt)) / Math.max(0.1, Math.sin(alt));
    sunE[i] = Math.sin(az) * k; sunN[i] = Math.cos(az) * k;
  });
  return { sunE, sunN };
}

export interface Place {
  /** The model's own ground there (m). */
  ground: number;
  bands: { valleyTop: number; alpineBottom: number };
}

/** The terms at several heights for every step of a series: one array per height, TERMS numbers per step. Hours without weather change nothing. */
export function termsAt(s: PointSeries, heights: readonly number[], place: Place, sky: Sunshine | undefined): Float32Array[] {
  const n = s.times.length, v = s.values;
  const hours = stepHours(s), sun = sunlight(s, sky);
  const out = heights.map(() => new Float32Array(n * TERMS));
  const open = heights.map((z) => openness(z, place.bands));
  for (let i = 0; i < n; i++) {
    const column = moistProfileAt(v, i), wind = windProfileAt(v, i, PROFILE_LEVELS);
    const mm = v.precipitation?.[i] ?? NaN, perHour = Number.isFinite(mm) ? Math.max(0, mm) / hours[i]! : 0;
    const t2 = v.temperature_2m?.[i] ?? NaN, rh2 = v.relative_humidity_2m?.[i] ?? NaN;
    heights.forEach((z, k) => {
      const o = i * TERMS, a = out[k]!;
      const t = column ? sampleProfile(column.gh, column.temp, z) : t2 - LAPSE * (z - place.ground);
      if (!Number.isFinite(t)) { a[o + T.density] = 100; return; }
      const rh = Math.max(5, Math.min(100, column ? sampleProfile(column.gh, column.rh, z) : Number.isFinite(rh2) ? rh2 : 80));
      const tw = column ? wetBulbAt(column, z) : wetBulb(t, rh);
      const share = shareFromWetBulb(tw);
      const w = wind ? terrainWind(wind, z, place.ground) : null;
      const shelter = WOODS_WIND + (1 - WOODS_WIND) * open[k]!;
      const u = w ? (w.speed / 3.6) * shelter : 0;
      a[o + T.snow] = perHour * share;
      a[o + T.density] = freshDensity(t);
      a[o + T.rain] = perHour * (1 - share);
      a[o + T.rainMelt] = BY_RAIN * perHour * (1 - share) * Math.max(0, t);
      a[o + T.soft] = Math.exp(STIFFER * Math.min(0, t));
      const thaw = Math.max(0, Math.min(1, t));
      a[o + T.warm] = t > 0 ? BY_WARMTH * t * thaw : 0;
      a[o + T.sun] = BY_SUN * sun[i]! * thaw * (WOODS_SUN + (1 - WOODS_SUN) * open[k]!);
      // Kuz'min's formula, mm a day; the snow's surface is no warmer than 0 °C.
      a[o + T.air] = Math.max(0, ((0.18 + 0.098 * u) * (vapour(Math.min(0, t)) - vapour(t) * (rh / 100))) / 24);
      if (w && u > liftingWind(t)) {
        const kg = (u ** CARRY_POWER / CARRY) * 3600;
        const [e, no] = toUV(1, w.dir);
        a[o + T.driftE] = e * kg; a[o + T.driftN] = no * kg;
      }
    });
  }
  return out;
}
