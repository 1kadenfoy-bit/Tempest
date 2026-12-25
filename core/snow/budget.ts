// The snow on the ground at one place, hour by hour (the Snow layer): what
// falls, what the wind moves, how it settles, what rain, sun and warm air
// take. Each hour's weather comes in as what it does to snow (terms, worked
// out in core/snow/terms.ts), so the same sum runs at the pin and for every
// square of the map.
//
// Two layers of snow are kept: the old snow, and what fell lately, which is
// lighter and settles faster. The published formulas and their numbers are
// named beside each constant; "How it's calculated" (layers/snow/method.ts)
// says the same, and docs/sections/weather.md what is an estimate of ours.

/** One hour's weather at one height, as numbers in a row. */
export const T = {
  /** Water falling as snow (mm in the hour), and how dense it lands (kg/m³). */
  snow: 0, density: 1,
  /** Water falling as rain (mm in the hour), and the snow it melts (mm of water). */
  rain: 2, rainMelt: 3,
  /** How fast cold snow settles against snow at 0 °C, 0 to 1. */
  soft: 4,
  /** Snow melted by warm air (mm of water in the hour). */
  warm: 5,
  /** Snow the sun would melt if it took in all its light (mm of water in the hour, on flat ground). */
  sun: 6,
  /** Snow that goes into the air as vapour (mm of water in the hour). */
  air: 7,
  /** What the wind can carry here (kg past each metre in the hour), eastward and northward. */
  driftE: 8, driftN: 9,
} as const;
export const TERMS = 10;

/** What changes the depth, in the order shown. */
export const FACTORS = ['snow', 'wind', 'settling', 'rain', 'warmth', 'air'] as const;
export type Factor = (typeof FACTORS)[number];

/** The ground itself: how steeply it rises to the east and to the north (metres per metre). */
export interface Slope { east: number; north: number }
export const FLAT: Slope = { east: 0, north: 0 };

/** The snow lying at a time. Water in mm (kg/m²), depth in m. */
interface Pack { water: number; depth: number; newWater: number; newDepth: number; dull: number }

const GRAVITY = 9.81;
/** Settling of loose snow by itself, per hour at 0 °C, slowing above this density (Anderson 1976, as in SNTHERM: 2.777e-6 per second, 0.046 per kg/m³). */
const LOOSE = 0.01, LOOSE_UNTIL = 150, LOOSE_FADE = 0.046;
/** How snow resists the weight above it (Anderson 1976: 3.6e6 N s/m² at 0 °C, 0.021 per kg/m³). */
const STIFF = 3.6e6, STIFF_DENSITY = 0.021;
/** Old snow loses this share of its depth in an hour (1.6% a day), whatever its density: measured at BC's snow stations, October to December 2026 (docs/05-data-sources.md). */
const OLD = 0.00067;
/** Melting snow settles this many times faster (SNTHERM), and snow being rained on this many (from the same stations, October to December 2026). */
const WET = 2, SOAKED = 7;
/** Seasonal snow gets no denser than this here (kg/m³). */
const DENSEST = 550;
/** New snow counts as old once it has settled to this (kg/m³). */
const OLD_FROM = 200;
/** Snow set down by the wind is packed (kg/m³). */
const DRIFT_DENSITY = 250;
/** The share of the lying new snow the wind can lift in an hour: older snow has bonded and stays. */
const LIFT = 0.25;
/** Snow carried past settles, or is lifted, over about this far (m), fully where the ground falls or rises this steeply. */
const FETCH_M = 500, FULL_SLOPE = 0.35;
/** The share of sunlight new and old melting snow send back, and how much an hour of melting dulls it. */
const BRIGHT = 0.85, DULL = 0.6, DULLING = 0.004;
/** Snow that brightens the ground again (mm of water). */
const COVERS = 3;

/** The density of snow lying `cm` deep, `day` days after January 1 (negative before it), in kg/m³ (Sturm and others 2010, alpine snow). */
export function lyingDensity(cm: number, day: number): number {
  const d = Math.max(-92, Math.min(181, day));
  return 1000 * ((0.5975 - 0.2237) * (1 - Math.exp(-0.0012 * cm - 0.0038 * d)) + 0.2237);
}

/** Days after January 1 as Sturm counts them: October to June, half a year on in the southern half of the Earth. */
export function snowDay(t: Date, lat: number): number {
  const jan1 = Date.UTC(t.getUTCFullYear(), 0, 1);
  let d = (t.getTime() - jan1) / 86_400_000 + (lat < 0 ? 182 : 0);
  if (d > 365) d -= 365;
  return d > 181 ? d - 365 : d;
}

export interface Hours {
  /** The weather, TERMS numbers per step. */
  terms: Float32Array;
  /** Hours each step lasts; amounts in `terms` are for one hour. */
  hours: ArrayLike<number>;
  /** The sun's direction at each step for sloping ground: how much east and north lean add, per metre of rise (see sunLean). Absent: flat ground everywhere. */
  sunE?: ArrayLike<number> | undefined;
  sunN?: ArrayLike<number> | undefined;
}

export interface Run {
  /** Depth (m) after each step. */
  depth: Float32Array;
  /** How much of the depth's change so far each factor made (m), per factor, after each step. */
  by?: Float32Array[] | undefined;
}

/** Runs steps `from` (included) to `to` (left out) on a pack, writing into `out`. `less`: the share of the falling snow counted. */
function steps(p: Pack, h: Hours, slope: Slope, from: number, to: number, out: Run | null, less: number): void {
  const t = h.terms, by = out?.by;
  for (let i = from; i < to; i++) {
    const o = i * TERMS, dt = h.hours[i]!;
    let snowed = 0, blown = 0, settled = 0, rained = 0, warmed = 0, aired = 0;
    // Snow falls.
    const fell = t[o + T.snow]! * dt * less;
    if (fell > 0) {
      snowed = fell / t[o + T.density]!;
      p.newWater += fell; p.newDepth += snowed;
      p.dull *= Math.max(0, 1 - fell / COVERS);
    }
    if (p.water + p.newWater > 0) {
      // The wind lifts new snow where the ground rises into it and sets it down where it falls away.
      const e = t[o + T.driftE]!, n = t[o + T.driftN]!, carried = Math.hypot(e, n);
      if (carried > 0.01 && p.newWater > 0) {
        const rise = (slope.east * e + slope.north * n) / carried;
        const part = Math.max(-1, Math.min(1, rise / FULL_SLOPE));
        const moved = Math.min((carried * Math.abs(part) * dt) / FETCH_M, p.newWater * (1 - (1 - LIFT) ** dt));
        if (part > 0) {
          const d = (p.newDepth * moved) / p.newWater;
          p.newWater -= moved; p.newDepth -= d; blown = -d;
        } else if (moved > 0) {
          const d = moved / DRIFT_DENSITY;
          p.newWater += moved; p.newDepth += d; blown = d;
        }
      }
      // Rain, warm air and sun melt it, the newest snow first; some goes into the air.
      const rain = t[o + T.rain]! * dt;
      const wetRain = rain > 0.1 * dt;
      rained = -melt(p, t[o + T.rainMelt]! * dt);
      const lean = h.sunE && h.sunN ? Math.max(0.15, Math.min(3, 1 - h.sunE[i]! * slope.east - h.sunN[i]! * slope.north)) : 1;
      const albedo = BRIGHT - (BRIGHT - DULL) * p.dull;
      const thaw = (t[o + T.warm]! + t[o + T.sun]! * lean * (1 - albedo)) * dt;
      if (thaw > 0) { warmed = -melt(p, thaw); p.dull = Math.min(1, p.dull + DULLING * dt * Math.min(1, thaw / dt)); }
      aired = -melt(p, t[o + T.air]! * dt);
      // It settles, wet snow faster.
      const wet = wetRain ? SOAKED : thaw > 0.1 * dt ? WET : 1;
      const before = p.depth + p.newDepth;
      settle(p, t[o + T.soft]!, wet, dt);
      settled = p.depth + p.newDepth - before;
      if (wetRain) { rained += settled / 2; settled /= 2; }
    }
    if (out) {
      out.depth[i] = p.depth + p.newDepth;
      if (by) {
        const add = [snowed, blown, settled, rained, warmed, aired];
        for (let f = 0; f < add.length; f++) by[f]![i] = (i > 0 ? by[f]![i - 1]! : 0) + add[f]!;
      }
    }
  }
}

/** Takes `mm` of water off the top; the depth it took (m). */
function melt(p: Pack, mm: number): number {
  if (!(mm > 0)) return 0;
  const before = p.depth + p.newDepth;
  const top = Math.min(mm, p.newWater);
  if (top > 0) { p.newDepth *= 1 - top / p.newWater; p.newWater -= top; }
  const rest = Math.min(mm - top, p.water);
  if (rest > 0) { p.depth *= 1 - rest / p.water; p.water -= rest; }
  if (p.newWater < 1e-3) { p.newWater = 0; p.newDepth = 0; }
  if (p.water < 1e-3) { p.water = 0; p.depth = 0; }
  return before - p.depth - p.newDepth;
}

function settle(p: Pack, soft: number, wet: number, dt: number): void {
  if (p.water > 0) p.depth = Math.min(p.depth, Math.max(p.water / DENSEST, p.depth * Math.exp(-OLD * wet * dt)));
  if (p.newWater > 0) {
    const density = p.newWater / p.newDepth;
    const loose = LOOSE * soft * (density > LOOSE_UNTIL ? Math.exp(-LOOSE_FADE * (density - LOOSE_UNTIL)) : 1);
    const pressed = (((p.newWater / 2) * GRAVITY * soft * soft) / (STIFF * Math.exp(STIFF_DENSITY * density))) * 3600;
    p.newDepth = Math.max(p.newWater / DENSEST, p.newDepth * Math.exp(-(loose + pressed) * wet * dt));
    if (p.newWater / p.newDepth >= OLD_FROM) { p.water += p.newWater; p.depth += p.newDepth; p.newWater = 0; p.newDepth = 0; }
  }
}

const packOf = (metres: number, day: number): Pack => {
  const depth = Math.max(0, metres);
  return { water: depth * lyingDensity(depth * 100, day), depth, newWater: 0, newDepth: 0, dull: 0.3 };
};

/**
 * The depth through all the hours, made to pass through the depth known at
 * one of them: `known` metres after step `at` (−1: before the first). The
 * snow lying at the start is found by trying; where even bare ground at the
 * start ends too deep, less of the snow since is counted.
 */
export function runSnow(h: Hours, slope: Slope, known: number, at: number, day: number, out: Run): void {
  const n = h.hours.length;
  let start = known, less = 1;
  if (at >= 0) {
    const ends = (from: number, share: number) => { const p = packOf(from, day); steps(p, h, slope, 0, at + 1, null, share); return p.depth + p.newDepth; };
    const near = 0.003;
    let miss = ends(start, 1) - known;
    for (let k = 0; k < 4 && Math.abs(miss) > near && !(start === 0 && miss > 0); k++) {
      start = Math.max(0, start - miss);
      miss = ends(start, 1) - known;
    }
    if (start === 0 && miss > near) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 7; k++) { less = (lo + hi) / 2; if (ends(0, less) > known) hi = less; else lo = less; }
    }
  }
  const p = packOf(start, day);
  if (at >= 0) steps(p, h, slope, 0, at + 1, out, less);
  steps(p, h, slope, at + 1, n, out, 1);
}
