// What a route's heights were measured from, and taking the trees out where
// they came from a satellite that reads the treetops (Kaden, Dec 23 2026).
// No downloads here: app/routes/ground.ts reads the terrain.

/** A detailed ground survey (5 m or finer, mostly laser scans), a coarser survey map, or the satellite model. */
export type Ground = 'scan' | 'survey' | 'satellite';

/** How much of a route each kind of ground covers, as whole percents that add to 100. */
export interface GroundShare {
  scan: number;
  survey: number;
  satellite: number;
  /** The trees could be taken out of the satellite's heights. */
  treesOut: boolean;
}

export function shareOf(kinds: readonly Ground[]): Omit<GroundShare, 'treesOut'> {
  const n = Math.max(1, kinds.length);
  const pct = (k: Ground) => Math.round((kinds.filter((x) => x === k).length / n) * 100);
  const scan = pct('scan'), survey = Math.min(100 - scan, pct('survey'));
  return { scan, survey, satellite: 100 - scan - survey };
}

/** Differences are averaged over this length of trail first, so one odd pixel is not a dip in the trail. */
const EVEN_M = 150;
/**
 * The satellite's height is kept where the tree-free model is less than this
 * much lower (open ground, where the satellite is the better of the two)…
 */
const FROM_M = 4;
/** …and the tree-free one is used whole from here, with a blend between. */
const FULL_M = 10;

/**
 * Metres to take off each point's height for the trees above it. `treeFree`
 * is null where that model could not be read; nothing is taken off there, nor
 * off surveyed ground.
 *
 * Tested Dec 23, 2026 against laser scans. BC trails: the typical error went
 * from 15 m to 4.4 m. Fourteen mountain areas in nine countries: from 7.0 m to
 * 4.1 m on average; better or the same in eleven, up to 2 m worse in three
 * (steep bare rock and high open ground, where the tree-free model reads low).
 */
export function treesAlong(heights: readonly number[], treeFree: readonly (number | null)[], kinds: readonly Ground[], spacingM: number): number[] {
  const half = Math.max(0, Math.round(EVEN_M / Math.max(1, spacingM) / 2));
  return heights.map((_, i) => {
    if (kinds[i] !== 'satellite') return 0;
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(heights.length - 1, i + half); j++) {
      const f = treeFree[j];
      if (f === null || f === undefined || kinds[j] !== 'satellite') continue;
      sum += heights[j]! - f;
      n++;
    }
    if (!n) return 0;
    const over = sum / n;
    return over <= FROM_M ? 0 : over * Math.min(1, (over - FROM_M) / (FULL_M - FROM_M));
  });
}

/** What the card says about a route's heights. */
export function groundText(g: GroundShare): string {
  const kinds: [string, number][] = [
    ['Detailed ground survey', g.scan], ['Coarser survey map', g.survey],
    [g.treesOut ? 'Satellite, with the trees estimated out' : 'Satellite, which can read the treetops', g.satellite],
  ];
  const on = kinds.filter(([, n]) => n > 0);
  return on.map(([name, n]) => (on.length === 1 ? `${name}.` : `${name}: ${n}%.`)).join(' ');
}
