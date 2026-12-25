// Clouds from a forecast's humidity by height. A forecast model does not say
// where each cloud is, but it gives the temperature and humidity at many
// heights; cloud forms where the air is close to saturated. From that column
// come the share of sky covered at each height, each cloud's base, top and
// thickness, and the kind it most likely is.
//
// Near the ground, damp air alone is not cloud: the lowest air is stirred, and
// cloud forms where that air has cooled enough on its way up to condense
// (overGround). Checked against airports, satellite pictures and cameras:
// docs/05-data-sources.md, "Clouds". No UI, no provider.
import { dewPoint } from '../temperature/feels-like';

/** The air at one height. */
export interface AirLevel { /** Metres above sea level. */ z: number; /** °C. */ t: number; /** Relative humidity over water, %. */ rh: number }

/** Relative humidity from which cloud starts to form, % (Sundqvist's critical humidity). */
export const CRITICAL_RH = 70;
/** From this share of sky on, a height counts as cloud. */
export const CLOUD_FROM = 0.3;
/** Low cloud is below this height, high cloud from the second one up (m above sea level). */
export const LOW_TOP = 2000;
export const HIGH_FROM = 6000;

/** The colours of low, middle and high cloud in the card, lightest lowest (Kaden's approved board, Dec 22 2026), and of the hours in cloud. */
export const CLOUD_COLORS = { low: '#F2F4F6', mid: '#A9B6C4', high: '#5F7388', inCloud: '#F5B83D' } as const;

/** The vapour pressure air at `t` °C can hold over water, hPa. */
const mostVapour = (t: number): number => 6.112 * Math.exp((17.62 * t) / (243.12 + t));

/**
 * Humidity as cloud sees it: over water when mild, over ice when cold (ice
 * clouds form in drier air), blended from −5 °C to −25 °C. Saturation
 * pressures from the WMO's Magnus formulas.
 */
export function cloudHumidity(rh: number, t: number): number {
  const ice = Math.min(1, Math.max(0, (-5 - t) / 20));
  if (!ice) return rh;
  const water = mostVapour(t);
  const frozen = 6.112 * Math.exp((22.46 * t) / (272.62 + t));
  return rh * (1 - ice + (ice * water) / frozen);
}

/** Share of the sky cloud covers at a height, 0 to 1 (Sundqvist et al. 1989). */
export function coverAt(rh: number, t: number): number {
  const h = cloudHumidity(rh, t);
  if (!Number.isFinite(h) || h <= CRITICAL_RH) return 0;
  return h >= 100 ? 1 : 1 - Math.sqrt((100 - h) / (100 - CRITICAL_RH));
}

export type CloudKind =
  | 'Cirrus' | 'Cirrostratus' | 'Altocumulus' | 'Altostratus' | 'Stratocumulus' | 'Stratus'
  | 'Cumulus' | 'Towering cumulus' | 'Cumulonimbus' | 'Nimbostratus';

/** How a kind is drawn: streaks, small dapples, lumps, a smooth sheet, or a tower. */
export type CloudForm = 'streaks' | 'dapples' | 'lumps' | 'sheet' | 'tower';
export const FORM: Record<CloudKind, CloudForm> = {
  Cirrus: 'streaks', Cirrostratus: 'sheet', Altocumulus: 'dapples', Altostratus: 'sheet', Stratocumulus: 'lumps', Stratus: 'sheet',
  Cumulus: 'lumps', 'Towering cumulus': 'tower', Cumulonimbus: 'tower', Nimbostratus: 'sheet',
};

/** One cloud in the column over a place. */
export interface Deck {
  base: number;
  top: number;
  /** The most of the sky it covers at any of its heights, 0 to 1. */
  cover: number;
  kind: CloudKind;
}

/** Temperature falls faster than this with height (°C per km): the air can bubble up, and cloud grows in heaps rather than sheets. */
const BUBBLING = 6.5;

/** The likely kind of a cloud, from its height, thickness, cover, and how fast the air cools through it. */
export function kindOf(base: number, top: number, cover: number, lapse: number): CloudKind {
  const thick = top - base;
  const heaped = lapse >= BUBBLING;
  if (base >= HIGH_FROM) return cover >= 0.8 && !heaped ? 'Cirrostratus' : 'Cirrus';
  if (thick >= 3000 && base < 3000) {
    if (heaped && cover < 0.95) return top >= 8000 ? 'Cumulonimbus' : 'Towering cumulus';
    return 'Nimbostratus';
  }
  if (base >= LOW_TOP) return heaped || thick < 1200 ? 'Altocumulus' : 'Altostratus';
  if (heaped) return cover < 0.6 ? 'Cumulus' : 'Stratocumulus';
  return cover >= 0.9 && thick < 700 ? 'Stratus' : 'Stratocumulus';
}

/** Temperature at a height, straight lines between levels. */
function tempAt(col: readonly AirLevel[], z: number): number {
  let i = 1;
  while (i < col.length - 1 && col[i]!.z < z) i++;
  const a = col[i - 1]!, b = col[i]!;
  return a.t + ((b.t - a.t) * (Math.min(b.z, Math.max(a.z, z)) - a.z)) / (b.z - a.z || 1);
}

/** The levels that can be read, lowest first. */
const tidy = (col: readonly AirLevel[]): AirLevel[] => col.filter((l) => Number.isFinite(l.z) && Number.isFinite(l.t) && Number.isFinite(l.rh)).sort((a, b) => a.z - b.z);

/** The lowest air that is taken as stirred together, m above the model's ground. The one number here found by testing: 300 to 400 m did about equally well. */
export const MIXED_DEPTH = 300;
const MIXED_STEP = 50;
/** Air lifted without cloud cools this much per metre (°C). */
const LIFTED_LAPSE = 0.0098;
/** The usual cooling with height (°C per m), to carry the lowest level's temperature down to the ground. */
const USUAL_LAPSE = 0.0065;
/** Metres a parcel rises for each °C between its temperature and dew point before it condenses. */
const RISE_PER_DEGREE = 125;
/** A level this close to the model's ground, or under it, is not free air. */
const CLEAR_OF_GROUND = 30;

/** The air at a height, straight lines between levels. */
function airAt(col: readonly AirLevel[], z: number): AirLevel {
  let i = 1;
  while (i < col.length - 1 && col[i]!.z < z) i++;
  const a = col[i - 1]!, b = col[i]!;
  const f = Math.min(1, Math.max(0, (z - a.z) / (b.z - a.z || 1)));
  return { z, t: a.t + (b.t - a.t) * f, rh: a.rh + (b.rh - a.rh) * f };
}

/**
 * How far above the ground at `ground` metres the lowest air, stirred
 * together, must rise before it condenses (the mixed-layer lifting
 * condensation level), m. `air` starts at the ground.
 */
export function condensationRise(air: readonly AirLevel[], ground: number): number {
  let t = 0, vapour = 0, n = 0;
  for (let up = 0; up <= MIXED_DEPTH; up += MIXED_STEP) {
    const l = airAt(air, ground + up);
    t += l.t + LIFTED_LAPSE * up;
    vapour += (l.rh / 100) * mostVapour(l.t);
    n++;
  }
  t /= n;
  return Math.max(0, RISE_PER_DEGREE * (t - dewPoint(t, Math.min(100, (100 * vapour) / n / mostVapour(t)))));
}

/**
 * The column as cloud can form in it, over the forecast model's own ground
 * (m above sea level): levels at or under that ground are left out, and under
 * the height where the lowest air condenses there is no cloud, however damp
 * the air. The column starts at that height, with dry air right under it.
 * `humidity` is the forecast's at 2 m (%); without it the lowest level's is
 * carried down. Without a known ground, or with too few levels, the column as
 * it came.
 */
export function overGround(column: readonly AirLevel[], ground: number | null, humidity?: number): AirLevel[] {
  const free = ground === null || !Number.isFinite(ground) ? [] : tidy(column).filter((l) => l.z > ground + CLEAR_OF_GROUND);
  if (ground === null || free.length < 2) return [...column];
  const first = free[0]!;
  const air = [{ z: ground, t: first.t + USUAL_LAPSE * (first.z - ground), rh: humidity !== undefined && Number.isFinite(humidity) ? humidity : first.rh }, ...free];
  const start = airAt(air, ground + condensationRise(air, ground));
  return [{ ...start, rh: 0 }, start, ...free.filter((l) => l.z > start.z)];
}

/**
 * The clouds over ground at `ground` metres, lowest first. Base and top are
 * where the cover crosses CLOUD_FROM between two levels; a cloud that reaches
 * the ground starts at the ground.
 */
export function decksOf(column: readonly AirLevel[], ground: number): Deck[] {
  const col = tidy(column);
  if (col.length < 2) return [];
  const c = col.map((l) => coverAt(l.rh, l.t));
  const decks: Deck[] = [];
  let base: number | null = c[0]! >= CLOUD_FROM ? col[0]!.z : null;
  let most = base === null ? 0 : c[0]!;
  const close = (top: number) => {
    if (base !== null && top > ground) {
      const from = Math.max(base, ground);
      const lapse = top - from > 50 ? ((tempAt(col, from) - tempAt(col, top)) / (top - from)) * 1000 : 0;
      decks.push({ base: from, top, cover: most, kind: kindOf(from, top, most, lapse) });
    }
    base = null;
    most = 0;
  };
  for (let i = 1; i < col.length; i++) {
    const a = c[i - 1]!, b = c[i]!;
    const cross = () => col[i - 1]!.z + ((CLOUD_FROM - a) / (b - a)) * (col[i]!.z - col[i - 1]!.z);
    if (base === null && b >= CLOUD_FROM) base = cross();
    else if (base !== null && b < CLOUD_FROM) { close(cross()); continue; }
    if (base !== null && b >= CLOUD_FROM && col[i]!.z >= ground) most = Math.max(most, b);
  }
  close(col[col.length - 1]!.z);
  return decks.map((d) => ({ ...d, cover: Math.max(CLOUD_FROM, d.cover) }));
}

/** The cover at a height, straight lines between levels. */
export function coverAtHeight(column: readonly AirLevel[], z: number): number {
  const col = tidy(column);
  if (!col.length) return NaN;
  if (z <= col[0]!.z) return coverAt(col[0]!.rh, col[0]!.t);
  for (let i = 1; i < col.length; i++) {
    const a = col[i - 1]!, b = col[i]!;
    if (z <= b.z) { const f = (z - a.z) / (b.z - a.z || 1); return coverAt(a.rh, a.t) * (1 - f) + coverAt(b.rh, b.t) * f; }
  }
  return 0;
}

export interface SkyCover { total: number; low: number; mid: number; high: number }

/**
 * Share of the sky covered, in all and by height. One cloud covers what its
 * fullest height covers; clouds apart from each other overlap by chance, as
 * forecast models count it (maximum–random overlap). A cloud's cover counts in
 * each height range it reaches.
 */
export function skyCover(decks: readonly Deck[]): SkyCover {
  const over = (list: readonly Deck[]) => 1 - list.reduce((clear, d) => clear * (1 - d.cover), 1);
  const within = (lo: number, hi: number) => over(decks.filter((d) => d.top > lo && d.base < hi));
  return { total: over(decks), low: within(-Infinity, LOW_TOP), mid: within(LOW_TOP, HIGH_FROM), high: within(HIGH_FROM, Infinity) };
}

/** The total split between low, middle and high, so the three stack up to it. */
export function split(c: SkyCover): [low: number, mid: number, high: number] {
  const sum = c.low + c.mid + c.high;
  return sum > 0 ? [(c.low / sum) * c.total, (c.mid / sum) * c.total, (c.high / sum) * c.total] : [0, 0, 0];
}

/** The sky in words, by the eighths weather observers use. */
export function skyWord(total: number): string {
  if (total < 0.06) return 'Clear';
  if (total < 0.32) return 'Mostly clear';
  if (total < 0.57) return 'Partly cloudy';
  if (total < 0.88) return 'Mostly cloudy';
  return 'Overcast';
}

/** Whether a height is inside one of the clouds. */
export const inCloud = (decks: readonly Deck[], z: number): boolean => decks.some((d) => z >= d.base - 1 && z <= d.top && d.cover >= 0.5);
