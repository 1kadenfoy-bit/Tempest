// Tide heights from a place's tide waves: a sum of cosines, one for each beat
// of the moon and the sun (the method of the tide tables). The waves' speeds,
// their starting points and the slow 18.6-year change of the moon's path come
// from @neaps/tide-predictor (MIT, version pinned), which follows the
// International Hydrographic Organization's tables. Works anywhere, any day,
// without signal.
import { astro, constituents } from '@neaps/tide-predictor';

/** A place's tide waves: which (by index into the names), how big (m) and how late (degrees). */
export interface Waves { which: Uint8Array; size: Float32Array; delay: Float32Array }

const DAY = 86_400_000, HOUR = 3_600_000, RAD = Math.PI / 180;

/** Every wave on one day: its angle at that day's start and its size there (both change slowly with the moon's path), and its speed (degrees an hour). */
interface Day { start: number; angle: Float64Array; factor: Float64Array; speed: Float64Array }
const days = new Map<string, Day>();

function dayOf(names: readonly string[], t: number): Day {
  const start = Math.floor(t / DAY) * DAY, key = `${start}|${names.length}`;
  const had = days.get(key);
  if (had) return had;
  const out: Day = { start, angle: new Float64Array(names.length), factor: new Float64Array(names.length), speed: new Float64Array(names.length) };
  const sky = astro(new Date(start)), middle = astro(new Date(start + DAY / 2));
  names.forEach((name, i) => {
    const c = constituents[name];
    if (!c) return;
    const { f, u } = c.correction(middle);
    out.angle[i] = c.value(sky) + u;
    out.factor[i] = f;
    out.speed[i] = c.speed;
  });
  if (days.size > 90) days.clear();
  days.set(key, out);
  return out;
}

/** The tide at a time (ms), metres from the place's middle level. `share`: how much of each wave to count (all of it without). */
export function tideAt(waves: Waves, names: readonly string[], t: number, share?: readonly number[]): number {
  const d = dayOf(names, t), h = (t - d.start) / HOUR;
  let sum = 0;
  for (let k = 0; k < waves.which.length; k++) {
    const i = waves.which[k]!, part = share ? share[i]! : 1;
    if (part) sum += part * waves.size[k]! * d.factor[i]! * Math.cos((d.angle[i]! + d.speed[i]! * h - waves.delay[k]!) * RAD);
  }
  return sum;
}

/** The waves the sun alone makes, and those of the seasons. K1 and K2 are the moon's and the sun's together: the sun's share of each is from their sizes in the tide itself. */
const SUN = new Set(['S2', 'T2', 'R2', 'P1', 'S1', 'S1_KV', 'S3', 'S4', 'S6', 'T3', 'R3', 'PI1', 'PHI1', 'PSI1', 'THETA1']);
const SEASON = new Set(['SA', 'SSA', 'SA_KV', 'STA']);
const BOTH: Record<string, number> = { K1: 0.317, K2: 0.285 };
export type Cause = 'moon' | 'sun' | 'season';
/** How much of each wave comes from one cause, by index. */
export function shareOf(names: readonly string[], cause: Cause): number[] {
  return names.map((n) => {
    const name = n.toUpperCase(), season = SEASON.has(name) ? 1 : 0, sun = season ? 0 : SUN.has(name) ? 1 : BOTH[name] ?? 0;
    return cause === 'season' ? season : cause === 'sun' ? sun : 1 - season - sun;
  });
}
