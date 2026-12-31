// What the Rivers layer holds, set by the app's wiring (app/rivers) and read by
// the layer (layers/rivers), so the layer never sees a provider. Pure state, no UI.
import type { DailyFlow, GaugeLine, RiverGauge } from './gauges';
import type { Reach } from './network';

/** Rapids on record by a pin: how far, and the name and class (I to VI) where the record has one. */
export interface RapidsNear { km: number; name?: string | undefined; cls?: string | undefined }
/** Water falling and melting on the land above a gauge, each hour from `from` (hours since 1970), in mm of water over that land. */
export interface Feed { from: number; rain: readonly number[]; melt: readonly number[]; snow: readonly number[] }

export interface RiverPin {
  lat: number;
  lon: number;
  /** The number of the gauge the pin stands at, or null. */
  gauge: number | null;
  /** The river at the pin where there is no gauge; null with none near. */
  reach: Reach | null;
  /** The rapids on record near it, nearest first. */
  rapids: readonly RapidsNear[];
  /** The river lines could not be read, so whether there is a river here is not known. */
  failed?: boolean;
}
export interface RiversState {
  gauges: readonly RiverGauge[];
  lines: readonly GaugeLine[];
  near: readonly number[][];
  /** Null until the pin's river has been looked for. */
  pin: RiverPin | null;
  /** By gauge id: what feeds it. */
  feeds: ReadonlyMap<string, Feed>;
  /** By gauge id: its flow each day of the past year. */
  years: ReadonlyMap<string, DailyFlow>;
  /** The newest reading of the pin's gauge, to the minute (ms). */
  read: number | null;
  /** Readings are on their way. */
  waiting: boolean;
  problem: string | null;
  cursor: number;
  shown: 'level' | 'change';
}

let state: RiversState = { gauges: [], lines: [], near: [], pin: null, feeds: new Map(), years: new Map(), read: null, waiting: true, problem: null, cursor: 0, shown: 'level' };
export const riversState = (): RiversState => state;
export function setRiversState(patch: Partial<RiversState>): void { state = { ...state, ...patch }; }
