// The map's look for the app's look, a time and a place: plain logic, so it runs in unit tests.
import type { Theme } from '../theme/tokens';
import { sunPosition } from './solar';

/** The sun's height when its upper edge meets the horizon, bent by the air: sunrise and sunset. */
const RISES = -0.83;

export const mapThemeAt = (look: Theme, time: Date, at: { lng: number; lat: number }): Theme =>
  look === 'light' || sunPosition(time, at.lat, at.lng).altitude > RISES ? 'light' : 'dark';
