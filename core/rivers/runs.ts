// The rapids that have a name and a class on record, by river. Classes are the
// International Scale of River Difficulty (I to VI). They come from trip
// reports and outfitters' pages, gathered December 26, 2026 from search
// results, not checked on the water: sources differ (the Elaho's rapids are
// also told as the Squamish's), and rapids change. The flows at which the
// Elaho and Squamish change class are BC Whitewater's.
import { distanceKm } from '../stations/stations';

export interface Rapid { name: string; cls?: string; note: string }
export interface RapidsRun {
  /** The stretch, as people call it. */
  name: string;
  cls: string;
  /** The gauges that speak for it, the first for places between them. */
  gauges: readonly string[];
  /** Flow (m³/s) at each gauge where the class goes from too low to the first, second, third… */
  steps?: Readonly<Record<string, readonly number[]>>;
  classes?: readonly string[];
  /** Where it runs: circles (latitude, longitude, km), and the least land its river drains there (km²). */
  near: readonly (readonly [number, number, number])[];
  least: number;
  rapids: readonly Rapid[];
  by: string;
}

export const RUNS: readonly RapidsRun[] = [
  {
    name: 'Elaho and Squamish', cls: 'III–IV', gauges: ['08GA071', '08GA022'],
    classes: ['III', 'III–IV', 'IV'], steps: { '08GA071': [60, 150, 300], '08GA022': [130, 300, 600] },
    near: [[50.2, -123.5, 13], [50.0, -123.33, 13]], least: 900,
    rapids: [
      { name: 'Devil’s Elbow', cls: 'III–IV', note: 'Sharp 110° bend at the start' },
      { name: 'Cheeseball', cls: 'IV', note: 'On the Elaho' },
      { name: 'Steamroller', cls: 'IV', note: 'The biggest waves, 3 to 4 m' },
      { name: '50/50', cls: 'IV', note: 'After Steamroller' },
      { name: 'Tombstone', cls: 'IV', note: 'After 50/50' },
    ],
    by: 'Names and classes from trip reports, flows from BC Whitewater. Sources differ, and rapids change.',
  },
  {
    name: 'Chilliwack', cls: 'II–IV', gauges: ['08MH103', '08MH001'], near: [[49.08, -121.75, 14]], least: 400,
    rapids: [{ name: 'Tamihi', note: 'Below the Tamihi Creek bridge' }, { name: 'Picket Fence', note: '' }, { name: 'Cable Pool', note: '' }, { name: 'Boulder Run', note: '' }, { name: 'Race Course', note: '' }],
    by: 'Names and the class of the whole stretch from trip reports. No class of their own on record. Sources differ, and rapids change.',
  },
  {
    name: 'Thompson, Spences Bridge to Lytton', cls: 'III–IV', gauges: ['08LF051'], near: [[50.37, -121.4, 10], [50.27, -121.52, 9]], least: 40000,
    rapids: [{ name: 'Frog', note: '' }, { name: 'Devil’s Kitchen', note: '' }, { name: 'Witch’s Cauldron', note: '' }, { name: 'Washing Machine', note: '' }, { name: 'Jaws of Death', note: 'The best known of them' }],
    by: 'Names and the class of the whole stretch from trip reports, which call it class V at high water. No class of their own on record. Sources differ, and rapids change.',
  },
];

/** The run at a gauge, or at a place on one of its rivers. */
export function runAt(at: { gauge?: string | undefined; lat: number; lon: number; area: number }): RapidsRun | null {
  return RUNS.find((r) => (at.gauge ? r.gauges.includes(at.gauge) : at.area >= r.least && r.near.some(([lat, lon, km]) => distanceKm(at, { lat, lon }) < km))) ?? null;
}
/** The class of a run at a flow, where that is on record: its step, 0 for too low. */
export const stepAt = (steps: readonly number[], q: number): number => steps.filter((s) => q >= s).length;
