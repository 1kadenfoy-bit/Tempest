// What the Waves layer holds, set by the app's wiring (app/waves) and read by
// the layer (layers/waves), so the layer never sees a provider. Pure state, no UI.
import type { Wind } from './growth';
import type { SeaHour } from './sea';

export interface WaveState {
  /** What the pin stands in; null until known. An inlet is salt water no wave model reaches. */
  water: 'sea' | 'inlet' | 'lake' | 'river' | 'land' | null;
  /** The sea at the pin, oldest first, every 3 hours. */
  hours: readonly SeaHour[];
  /** Down a lake: places from one end to the other, with their own hours. */
  places: readonly { name: string; hours: readonly SeaHour[] }[];
  /** Open water round the pin (km), clockwise from north; null where a wave model speaks. */
  open: Float32Array | null;
  /** The wind at the pin by hour (ms). */
  winds: ReadonlyMap<number, Wind>;
  /** The pin is near the surf beaches. */
  surf: boolean;
  /** The runs the pin's numbers are from: the coastal model's, the global one's, and the wind's (with its name). */
  coastal: Date | null; global: Date | null; wind: { run: Date; model: string } | null;
  /** The coastal model's last hour at the pin; the global one goes on from there. */
  coastalTo: number | null;
  /** Why something is missing, in plain words, or null. */
  problem: string | null;
  cursor: Date | null;
  shown: 'all' | 'swell';
}

let state: WaveState = { water: null, hours: [], places: [], open: null, winds: new Map(), surf: false, coastal: null, global: null, wind: null, coastalTo: null, problem: null, cursor: null, shown: 'all' };

export const waveState = (): WaveState => state;
export function setWaveState(patch: Partial<WaveState>): void { state = { ...state, ...patch }; }
