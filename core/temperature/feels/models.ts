// The four feels-like models the pin can show (Kaden, Dec 20, 2026), each
// split into Air + Wind + Humidity + Sky:
// - simple: Environment Canada's wind chill and humidex (core/temperature/feels-like.ts);
// - utci: the Universal Thermal Climate Index;
// - ireq: ISO 11079, the calm, shaded, 50% humidity temperature at which a
//   walker needs the same clothing as now (10 °C and colder);
// - hsda: the US Army's heat model, the calm, shaded, 50% humidity temperature
//   at which a walker in shorts and a t-shirt levels off at the same core
//   temperature as now (10 to 50 °C).
// Wind is the one at the place's own height (core/wind/at-pin.ts); at the body it is 0.68 of that (UTCI's
// log profile from 10 m to 1.1 m over open ground).
import { dewPoint, feelsLike } from '../feels-like';
import { cloNeeded } from './ireq';
import { HSDA_AIR, hsda } from './hsda';
import { utci } from './utci';

export type FeelsModel = 'simple' | 'utci' | 'ireq' | 'hsda';
export const FEELS_MODELS: readonly FeelsModel[] = ['simple', 'utci', 'ireq', 'hsda'];

export const BODY = Math.log(1.1 / 0.01) / Math.log(10 / 0.01);
const KMH = 1 / 3.6;

export type Activity = 'stand' | 'walk' | 'active';
/** Work (W/m²) and walking speed (m/s) for each activity. */
export const ACTIVITIES: Record<Activity, { met: number; walk: number; label: string }> = {
  stand: { met: 80, walk: 0, label: 'Standing' },
  walk: { met: 135, walk: 1.1, label: 'Walking' },
  active: { met: 260, walk: 0.8, label: 'Active' },
};

export const MODEL_INFO: Record<FeelsModel, { label: string; about: string; range: string; min: number; max: number }> = {
  simple: { label: 'Simple', about: 'Environment Canada wind chill, humidex', range: 'all temps', min: -Infinity, max: Infinity },
  utci: { label: 'UTCI', about: 'Universal Thermal Climate Index', range: '−50 to 50°', min: -50, max: 50 },
  ireq: { label: 'IREQ', about: 'ISO 11079 clothing model', range: '10° and below', min: -Infinity, max: 10 },
  hsda: { label: 'HSDA', about: 'US Army heat strain model', range: '10 to 50°', min: HSDA_AIR[0], max: HSDA_AIR[1] },
};

export interface FeelsInput {
  /** Air at the pin (°C). */
  t: number;
  /** Relative humidity (%). */
  rh: number;
  /** Wind over the ground at the place's own height, as the wind layer shows it (km/h). */
  wind: number;
  /** Mean radiant temperature (°C); null when the sky is not known (taken as the air's). */
  tr: number | null;
  /** Dew point (°C) for the simple model's humidex; from rh and t when left out. */
  dew?: number;
}

export const inRange = (m: FeelsModel, t: number): boolean => t >= MODEL_INFO[m].min && t <= MODEL_INFO[m].max;

const bodyWind = (kmh: number) => kmh * KMH * BODY;

/** Clothing an activity needs to be comfortable (clo), ISO 11079 with a wind-proof outer layer. */
export function cloFor(x: FeelsInput, a: Activity): number {
  const { met, walk } = ACTIVITIES[a];
  return cloNeeded({ t: x.t, tr: x.tr ?? x.t, v: Math.min(18, Math.max(0.4, bodyWind(x.wind))), rh: x.rh, met, walk, p: 1 });
}

/** Core temperature where a person levels off and their sweat (L/h), in shorts and a t-shirt. */
export function heatFor(x: FeelsInput, a: Activity): { core: number; sweat: number } {
  return hsda({ t: x.t, rh: x.rh, v: bodyWind(x.wind), tr: x.tr ?? x.t, met: ACTIVITIES[a].met });
}

/** A rising or falling table of a calm-shade reference, for turning a state back into a temperature. */
function table(from: number, to: number, f: (x: number) => number) {
  const xs: number[] = [], ys: number[] = [];
  for (let x = from; x <= to + 1e-9; x += 0.25) { xs.push(x); ys.push(f(x)); }
  const rising = ys[ys.length - 1]! > ys[0]!;
  return (y: number): number => {
    const n = ys.length;
    const at = (i: number) => (rising ? ys[i]! : -ys[i]!);
    const yy = rising ? y : -y;
    if (yy <= at(0)) return xs[0]!;
    if (yy >= at(n - 1)) return xs[n - 1]!;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at(mid) <= yy) lo = mid; else hi = mid; }
    return xs[lo]! + ((yy - at(lo)) / (at(hi) - at(lo))) * (xs[hi]! - xs[lo]!);
  };
}

let ireqBack: ((clo: number) => number) | null = null;
let hsdaBack: ((core: number) => number) | null = null;
const calm = (x: number): FeelsInput => ({ t: x, rh: 50, wind: 0, tr: x });

function rawValue(m: FeelsModel, x: FeelsInput): number {
  switch (m) {
    case 'simple': return feelsLike(x.t, x.wind, x.dew ?? dewPoint(x.t, x.rh)).value;
    case 'utci': return utci(x.t, x.rh, x.wind * KMH, x.tr ?? x.t);
    case 'ireq':
      ireqBack ??= table(-100, 40, (t) => cloFor(calm(t), 'walk'));
      return ireqBack(cloFor(x, 'walk'));
    case 'hsda':
      hsdaBack ??= table(-20, 70, (t) => heatFor(calm(t), 'walk').core);
      return hsdaBack(heatFor(x, 'walk').core);
  }
}

/** The model's feels-like (°C), or NaN where the model does not reach (out of its temperature range). */
export function feelsValue(m: FeelsModel, x: FeelsInput): number {
  if (!Number.isFinite(x.t) || !Number.isFinite(x.wind) || !inRange(m, x.t)) return NaN;
  return rawValue(m, x);
}

export interface FeelsParts { total: number; air: number; wind: number; humidity: number; sky: number | null }

/**
 * The feels-like as Air + Wind + Humidity + Sky. Simple: wind chill is the
 * wind's part and humidex the humidity's. The other models: each factor's fair
 * share (Shapley) of the change from calm, 50% humidity and shade, so the parts
 * always add up to the total whatever order they are added in. Where a model's
 * calm-shade value is not the air itself (UTCI's calm is 0.5 m/s), the
 * difference goes with the wind.
 */
export function feelsParts(m: FeelsModel, x: FeelsInput): FeelsParts | null {
  const total = feelsValue(m, x);
  if (!Number.isFinite(total)) return null;
  if (m === 'simple') {
    // The simple model has no sky: always 0.
    const sky = 0;
    const f = feelsLike(x.t, x.wind, x.dew ?? dewPoint(x.t, x.rh));
    return { total, air: x.t, wind: f.kind === 'wind chill' ? total - x.t : 0, humidity: f.kind === 'humidex' ? total - x.t : 0, sky };
  }
  const now = { wind: x.wind, rh: x.rh, tr: x.tr ?? x.t };
  const ref = { wind: 0, rh: 50, tr: x.t };
  type Key = 'wind' | 'rh' | 'tr';
  const memo = new Map<number, number>();
  const val = (mask: number) => {
    let v = memo.get(mask);
    if (v === undefined) {
      const pick = (k: number, key: Key) => ((mask >> k) & 1 ? now[key] : ref[key]);
      v = rawValue(m, { t: x.t, wind: pick(0, 'wind'), rh: pick(1, 'rh'), tr: pick(2, 'tr') });
      memo.set(mask, v);
    }
    return v;
  };
  // Shapley weights for three factors: 1/3 alone, 1/6 with one other, 1/3 with both.
  const share = (k: number) => {
    const bit = 1 << k;
    let s = 0;
    for (let mask = 0; mask < 8; mask++) {
      if (mask & bit) continue;
      const n = ((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1));
      s += (n === 1 ? 1 / 6 : 1 / 3) * (val(mask | bit) - val(mask));
    }
    return s;
  };
  const w = share(0), h = share(1), s = share(2);
  const base = val(0);
  const all = val(7);
  return { total: all, air: x.t, wind: w + (base - x.t), humidity: h, sky: x.tr === null ? null : s };
}

/** Garment insulation of common outfits (clo): thermal manikin measurements (Nomoto et al., as in pythermalcomfort's JOS-3 tables). */
export const OUTFITS: readonly { clo: number; text: string }[] = [
  { clo: 0.53, text: 't-shirt, shorts' },
  { clo: 0.8, text: 'long sleeves, pants' },
  { clo: 1.07, text: 'long sleeves, pants, fleece' },
  { clo: 1.18, text: 'long sleeves, pants, winter jacket' },
  { clo: 1.84, text: 'fleece, shell, ski pants' },
  { clo: 2.53, text: 'down jacket, ski pants' },
  { clo: 2.75, text: 'down jacket, ski pants, toque' },
  { clo: 3.27, text: 'down jacket, ski pants, toque, gloves' },
];

/** The lightest common outfit that gives at least this much warmth. */
export function outfitFor(clo: number): string {
  return (OUTFITS.find((o) => o.clo >= clo - 0.05) ?? { text: 'more than a full ski outfit' }).text;
}
