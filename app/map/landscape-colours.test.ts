// Area: maps
import { describe, expect, it } from 'vitest';
import { COVER, KINDS } from '../../core/landscape/plants';
import { LEAFY, NORTH, REGIONS, lookOf } from '../../core/landscape/regions';
import { groundPalette, kindLooks, SLOTS, woodsPalette } from './landscape-colours';

describe('the landscapes’ colours', () => {
  it('has a colour for every class in every landscape and season', () => {
    for (const season of ['spring', 'summer', 'fall', 'winter'] as const) for (const theme of ['light', 'dark'] as const) {
      const p = groundPalette(theme, () => lookOf(season));
      for (let r = 1; r < REGIONS; r++) for (const c of Object.values(COVER)) expect(p.slice((r * SLOTS + c) * 3, (r * SLOTS + c) * 3 + 3).some((v) => v > 0), `${season} ${r} ${c}`).toBe(true);
    }
  });

  it('turns the maples red in fall and bares them in winter, while the firs stay green', () => {
    const at = (season: 'summer' | 'fall' | 'winter') => kindLooks('dark', LEAFY, lookOf(season));
    const maple = KINDS.indexOf('leafy'), fir = KINDS.indexOf('fir');
    const [r0, g0] = at('summer')[maple]!.leaves[0], [r1, g1] = at('fall')[maple]!.leaves[0];
    expect(g0).toBeGreaterThan(r0);
    expect(r1).toBeGreaterThan(g1);
    expect(at('winter')[maple]!.bare).toBe(true);
    expect(at('winter')[fir]!.bare).toBe(false);
    expect(at('winter')[fir]!.leaves).toEqual(at('summer')[fir]!.leaves);
  });

  it('brings lighter, fresher green in spring, on leaves that are out', () => {
    const at = (season: 'spring' | 'summer') => kindLooks('dark', LEAFY, lookOf(season))[KINDS.indexOf('birch')]!;
    expect(at('spring').bare).toBe(false);
    expect(at('spring').leaves[0][1]).toBeGreaterThan(at('summer').leaves[0][1]);
  });

  it('keeps the northern forest green from far off in winter, and leaves the open ground as it is', () => {
    const ground = groundPalette('light', () => lookOf('winter')), woods = woodsPalette('light', ground);
    const at = (p: Uint8Array, c: number) => [...p.slice((NORTH * SLOTS + c) * 3, (NORTH * SLOTS + c) * 3 + 3)] as [number, number, number];
    const [r, g] = at(woods, COVER.needle);
    expect(g).toBeGreaterThan(r + 15);
    expect(at(woods, COVER.grass)).toEqual(at(ground, COVER.grass));
  });
});
