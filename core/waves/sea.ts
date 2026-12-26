// A sea at one place and time: how high, how long between crests, where from,
// and the groups of waves it is made of. Pure numbers, no UI.

/** One group of waves running together. */
export interface Train {
  /** Swell from storms far away, a second swell, or waves the wind makes here. */
  kind: 'swell' | 'second' | 'wind';
  /** Height (m), seconds between crests, degrees it comes from. */
  h: number; t: number; from: number;
}
export interface Sea {
  h: number; t: number; from: number;
  /** Highest first. */
  trains: Train[];
  /** For waves worked out from the wind: the wind (km/h), the hours it blew and the open water it crossed (km). */
  made?: { wind: number; hours: number; km: number } | undefined;
}
export interface SeaHour extends Sea { time: number }

/** The biggest wave of a spell of about 20 minutes, in heights: what 13 BC buoys measured in December 2026. */
export const BIGGEST = 1.5;
/** A group lower than this (m) is left out. */
const NOTHING = 0.05;
const G = 9.81;

const RAD = Math.PI / 180;
export const turn = (deg: number): number => ((deg % 360) + 360) % 360;
/** The mean of directions (degrees), each with its weight. */
export function meanFrom(of: readonly { from: number; weight: number }[]): number {
  let e = 0, n = 0;
  for (const x of of) { e += Math.sin(x.from * RAD) * x.weight; n += Math.cos(x.from * RAD) * x.weight; }
  return turn(Math.atan2(e, n) / RAD);
}

export interface SeaParts { h: number; t: number; from: number; swell?: Partial<Omit<Train, 'kind'>> | undefined; second?: Partial<Omit<Train, 'kind'>> | undefined; wind?: Partial<Omit<Train, 'kind'>> | undefined }
/**
 * A sea from a model's numbers. A second swell the source does not give is
 * what is left of the whole: waves together hold the energy of their parts,
 * which goes with the height squared.
 */
export function seaOf(p: SeaParts): Sea | null {
  if (!(p.h >= 0) || !Number.isFinite(p.t) || !Number.isFinite(p.from)) return null;
  const trains: Train[] = [], add = (kind: Train['kind'], x: Partial<Omit<Train, 'kind'>> | undefined) => {
    if (x && (x.h ?? 0) > NOTHING && Number.isFinite(x.t) && Number.isFinite(x.from)) trains.push({ kind, h: x.h!, t: x.t!, from: turn(x.from!) });
  };
  add('swell', p.swell); add('second', p.second); add('wind', p.wind);
  if (!trains.length && p.h > 0) trains.push({ kind: 'wind', h: p.h, t: p.t, from: turn(p.from) });
  return { h: p.h, t: p.t, from: turn(p.from), trains: trains.sort((a, b) => b.h - a.h) };
}

/** Height of the swell alone. */
export const swellHeight = (s: Sea): number => Math.sqrt(s.trains.reduce((e, x) => e + (x.kind === 'wind' ? 0 : x.h * x.h), 0));
/** The share of the energy in the swell, 0 to 1. */
export function swellShare(s: Sea): number {
  const all = s.trains.reduce((e, x) => e + x.h * x.h, 0);
  return all > 0 ? swellHeight(s) ** 2 / all : 0;
}

/** Two seas for one place, `w` of the first: energies add, so heights blend as squares. */
export function blendSeas(a: Sea | null, b: Sea | null, w: number): Sea | null {
  if (!a || !b) return a ?? b;
  if (w >= 1) return a;
  if (w <= 0) return b;
  const h = Math.sqrt(w * a.h * a.h + (1 - w) * b.h * b.h), main = w >= 0.5 ? a : b, scale = main.h > 0 ? h / main.h : 0;
  return { ...main, h, t: w * a.t + (1 - w) * b.t, from: meanFrom([{ from: a.from, weight: w * a.h }, { from: b.from, weight: (1 - w) * b.h }]), trains: main.trains.map((x) => ({ ...x, h: x.h * scale })) };
}

/**
 * Height where the waves first break at a beach: each group turned onto the
 * beach, then grown as it shoals (Komar and Gaughan 1973). `faces`: degrees
 * the beach looks towards.
 */
export function surfHeight(s: Sea, faces: number): number {
  let energy = 0;
  for (const x of s.trains) {
    const onto = Math.cos((x.from - faces) * RAD);
    if (onto > 0.05) energy += (0.39 * G ** 0.2 * (x.t * x.h * x.h * onto) ** 0.4) ** 2;
  }
  return Math.sqrt(energy);
}

/** How the energy spreads round each group's own period (s): the width of the hump. */
const HUMP = 1.5;
/** Height of the waves near a period: each group as a hump round its own. */
export const heightNear = (s: Sea, period: number): number =>
  Math.sqrt(s.trains.reduce((e, x) => e + x.h * x.h * Math.exp(-(((x.t - period) / HUMP) ** 2) / 2), 0));

/** Surf beaches the app knows, and the way each looks out to sea (degrees). */
export const BEACHES: readonly { name: string; lat: number; lon: number; faces: number }[] = [
  { name: 'Chesterman', lat: 49.117, lon: -125.889, faces: 228 },
  { name: 'Cox Bay', lat: 49.101, lon: -125.877, faces: 268 },
  { name: 'Long Beach', lat: 49.062, lon: -125.748, faces: 245 },
  { name: 'Florencia', lat: 48.999, lon: -125.644, faces: 215 },
];
