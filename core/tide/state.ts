// What the Tides layer holds, set by the app's wiring (app/tide) and read by
// the layer (layers/tide), so the layer never sees a provider. Pure state, no UI.
import type { Series } from './series';
import type { TideStations } from './stations';
import type { Water } from './water';

/** What a current comes from: a forecast, and the one that takes over before and after its hours. */
export interface Forecast { name: string; short: string; km: number; run: Date }
export interface FlowSource { first: Forecast; then: Forecast | null }

export interface TideState {
  all: TideStations | null;
  /** The water at the pin; null until the stations are read and the pin's height is known. */
  water: Water | null;
  /** The weather's part at the pin's station (m), and the run it is from; null while loading or without a connection. */
  surge: Series | null;
  surgeRun: Date | null;
  /** The weather's part is on its way: the height is not said yet, as it would jump. */
  waiting: boolean;
  /** The rivers' and the lake's levels, by name. */
  rivers: ReadonlyMap<string, Series>;
  /** The last reading of the gauges. */
  read: Date | null;
  /** The current at the pin, metres a second towards the east and north; `none`: no current forecast there. */
  flow: { east: Series; north: Series; of: FlowSource } | null | 'none';
  /** The open sea's level at the pin, where no station is near, and the run it is from. */
  open: Series | null;
  openRun: Date | null;
  /** Why something is missing, in plain words, or null. */
  problem: string | null;
  cursor: Date | null;
  shown: 'height' | 'flow';
}

let state: TideState = { all: null, water: null, surge: null, surgeRun: null, waiting: false, rivers: new Map(), read: null, flow: null, open: null, openRun: null, problem: null, cursor: null, shown: 'height' };

export const tideState = (): TideState => state;
export function setTideState(patch: Partial<TideState>): void { state = { ...state, ...patch }; }
