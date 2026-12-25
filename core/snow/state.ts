// What the Snow layer holds, set by the app's wiring (app/snow) and read by
// the layer (layers/snow), so the layer never sees a provider. Pure state, no UI.
import type { DepthField } from './ground-depth';
import type { Slope } from './budget';

export interface SnowState {
  /** The snow lying around the pin, its hour, and where it comes from in a few words; null while loading. */
  field: DepthField | null;
  at: Date | null;
  source: string | null;
  /** Stations that measure snow near enough to count at the pin. */
  stations: number;
  /** Why there is no snow on the ground known, in plain words, or null. */
  problem: string | null;
  /** The pin, its slope (null while loading) and the model's own ground there (m). */
  pin: { lat: number; lon: number } | null;
  slope: Slope | null;
  ground: number | null;
  cursor: Date | null;
  /** Hours one bar covers: the change is over the bar holding the cursor. */
  barHours: number;
  /** What the map shows. */
  shown: 'depth' | 'change';
}

let state: SnowState = { field: null, at: null, source: null, stations: 0, problem: null, pin: null, slope: null, ground: null, cursor: null, barHours: 12, shown: 'depth' };

export const snowState = (): SnowState => state;
export function setSnowState(patch: Partial<SnowState>): void { state = { ...state, ...patch }; }
