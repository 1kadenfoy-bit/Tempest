// What the Clouds layer holds, set by the app's wiring (app/clouds) and read by
// the layer (layers/clouds), so the layer never sees a provider. Pure state.
import { decksOf, inCloud, skyCover, type AirLevel, type Deck, type SkyCover } from './clouds';
import type { Side } from './slice';

/** The air over the pin, step by step. */
export interface PinAir {
  times: Date[];
  /** Hours each step stands for. */
  stepHours: number[];
  columns: AirLevel[][];
}

/** The slice through the pin, in the direction picked, at the cursor's step. */
export interface SideSlice {
  side: Side;
  time: Date;
  /** Kilometres from the pin at each end. */
  halfKm: number;
  columns: AirLevel[][];
  /** Ground height along the slice (finer than the columns); null until known. */
  ground: number[] | null;
  /** The cursor has moved on and its own picture is still being read: this one is an earlier hour's. */
  waiting?: boolean;
}

export interface CloudState {
  pin: { lat: number; lon: number; elevation: number | null } | null;
  cursor: Date | null;
  air: PinAir | null;
  problem: string | null;
  slice: SideSlice | null;
  /** The model and grid the map's clouds come from now. */
  source: { label: string; gridKm: number } | null;
  /** Share of the screen under each sky, for the In view line. */
  view: { covered: number; lowest: number | null } | null;
}

let state: CloudState = { pin: null, cursor: null, air: null, problem: null, slice: null, source: null, view: null };
export const cloudState = (): CloudState => state;
export function setCloudState(patch: Partial<CloudState>): void { state = { ...state, ...patch }; }

/** The sky over the pin at one step. */
export interface PinSky { time: Date; hours: number; decks: Deck[]; cover: SkyCover; pinInCloud: boolean }

let made: { air: PinAir; ground: number; skies: PinSky[] } | null = null;
/** The pin's clouds at every step, over its own ground (worked out once per series and height). */
export function pinSkies(s: CloudState = state): PinSky[] {
  if (!s.air) return [];
  const ground = Math.max(0, s.pin?.elevation ?? 0);
  if (made?.air === s.air && made.ground === ground) return made.skies;
  const skies = s.air.times.map((time, i): PinSky => {
    const decks = decksOf(s.air!.columns[i]!, ground);
    return { time, hours: s.air!.stepHours[i]!, decks, cover: skyCover(decks), pinInCloud: inCloud(decks, ground) };
  });
  made = { air: s.air, ground, skies };
  return skies;
}

/** The step for a time: the last at or before it, unless it is older than its own length (or 3 h); −1 for none. */
export function skyIndexAt(skies: readonly PinSky[], t: Date | null): number {
  if (!t) return -1;
  let i = -1;
  for (let k = 0; k < skies.length && skies[k]!.time <= t; k++) i = k;
  if (i < 0) return -1;
  return t.getTime() - skies[i]!.time.getTime() < Math.max(1, skies[i]!.hours) * 3_600_000 ? i : -1;
}

/** Hours the pin spends in cloud in the `hours` after t. */
export function hoursInCloud(skies: readonly PinSky[], t: Date, hours: number): number {
  const end = t.getTime() + hours * 3_600_000;
  return skies.reduce((n, s) => n + (s.pinInCloud && s.time >= t && s.time.getTime() < end ? s.hours : 0), 0);
}
