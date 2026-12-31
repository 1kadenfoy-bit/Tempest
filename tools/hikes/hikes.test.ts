// Area: maps
// How the list of hikes is worded and rated when it is built (tools/hikes/).
import { describe, expect, it } from 'vitest';
import { matchPublished, tellApart, tidyStart, wellNamed, withNames } from './finish.mjs';
import { core, fold } from './make.mjs';
import { GROUPS, statesOf, stateName } from './states.mjs';
import { asksPermit, pathOf } from './source.mjs';
import { difficultyOf, passCamps } from './write.mjs';

const hike = (more: object) => ({ name: 'Ridge Lake', la: 499_000_000, lo: -1230_000_000, m: 4000, shape: 'out-and-back', via: [] as string[], names: ['Ridge Lake'], from: '', start: { kind: 'parking' } as { kind: string; name?: string; road?: string }, ...more });

describe('names', () => {
  it('reads a name the same with or without accents, apostrophes and capitals', () => {
    expect(fold("Benjie's Lake")).toBe(fold('benjies lake'));
    expect(fold('Lac à la Pêche')).toBe('lac a la peche');
  });
  it('takes "Trail" as no part of what a hike is called', () => {
    expect(core('Garibaldi Lake Trail')).toBe(core('Garibaldi Lake'));
  });
  it('leaves out map codes, bare words and networks, and takes the other name where there is one', () => {
    for (const n of ['28', 'LR-2', 'GDT ewr', 'Lookout', 'City of Brampton Multi-Use Trails', 'Watt Mountain Snowmobile Trail']) expect(wellNamed(n), n).toBe(false);
    for (const n of ['Trail 8 (Backside)', 'Lookout Trail', 'Lac Noir', 'Crypt Lake']) expect(wellNamed(n), n).toBe(true);
    const kept = withNames([hike({ name: '28', also: ['Big Rocky Lake'], where: 'Nova Scotia' }), hike({ name: 'R5', where: 'Quebec' }), hike({})]);
    expect(kept.map((h: { name: string }) => h.name)).toEqual(['Big Rocky Lake']);
  });
  it('says a car park as the place people set out from', () => {
    expect(tidyStart('Rubble Creek Trailhead')).toBe('Rubble Creek');
    expect(tidyStart('Stationnement du Lac Vert')).toBe('Lac Vert');
  });
  it('tells two ways to one place apart by where they start, else by the trail', () => {
    const [a, b] = tellApart([hike({ start: { kind: 'trailhead', name: 'North Creek Trailhead' } }), hike({ start: { kind: 'trailhead', name: 'South Creek Trailhead' } })]);
    expect([a.from, b.from]).toEqual(['from North Creek', 'from South Creek']);
    const [c, d] = tellApart([hike({ via: ['Old Growth Trail'] }), hike({ via: ['Creek Trail'] })]);
    expect([c.from, d.from]).toEqual(['by Old Growth Trail', 'by Creek Trail']);
    expect(tellApart([hike({})])[0].from).toBe('');
  });
});

describe('how hard', () => {
  it('goes by length and climb together', () => {
    expect(difficultyOf({ m: 1500, climb: 40, shape: 'out-and-back', sac: 0 })).toBe('easy');
    expect(difficultyOf({ m: 9000, climb: 820, shape: 'out-and-back', sac: 0 })).toBe('hard');
    expect(difficultyOf({ m: 15_000, climb: 1500, shape: 'out-and-back', sac: 0 })).toBe('very hard');
  });
  it('is hard for a long steep climb, however short the walk', () => {
    expect(difficultyOf({ m: 2550, climb: 805, shape: 'out-and-back', sac: 0 })).toBe('hard');
  });
  it('is never easy where the map marks hands-on ground', () => {
    expect(difficultyOf({ m: 500, climb: 20, shape: 'out-and-back', sac: 4 })).toBe('hard');
  });
});

describe('camps', () => {
  it('marks a hike that passes one, not one that ends there or goes by at a distance', () => {
    const line = [[-123, 49.9], [-123, 49.91], [-123, 49.92]];
    const lake = { kind: 'lake', line, camp: false }, camp = { kind: 'camp', line, camp: false }, far = { kind: 'lake', line: line.map(([x, y]) => [x! + 0.004, y]), camp: false };
    passCamps([lake, camp, far], [{ kind: 'camp', at: [-123.001, 49.91] }]);
    expect([lake.camp, camp.camp, far.camp]).toEqual([true, false, false]);
  });
});

describe('what the parks publish', () => {
  const box = { Park: [-124, 49, -122, 51] };
  it('goes to the hike of that name and length', () => {
    const near = hike({}), far = hike({ m: 9000 });
    const report = matchPublished([near, far], [{ park: 'Park', name: 'Ridge Lake', km: 8 }], box);
    expect(report[0].hit).toBe(near);
  });
  it('is left out when the length does not fit', () => {
    expect(matchPublished([hike({})], [{ park: 'Park', name: 'Ridge Lake', km: 20 }], box)[0].hit).toBeNull();
  });
});

describe('the states of the US', () => {
  it('puts a place in its state, from outlines that share their borders', () => {
    // Two squares side by side: the border between them is drawn once, and one of them reads it backwards.
    const at = statesOf({
      transform: { scale: [1, 1], translate: [-100, 40] },
      arcs: [[[1, 0], [0, 1]], [[1, 1], [-1, 0], [0, -1], [1, 0]], [[1, 0], [1, 0], [0, 1], [-1, 0]]],
      objects: { states: { geometries: [{ type: 'Polygon', arcs: [[0, 1]], properties: { name: 'West' } }, { type: 'MultiPolygon', arcs: [[[2, -1]]], properties: { name: 'East' } }] } },
    });
    expect([at([-99.5, 40.5]), at([-98.5, 40.5]), at([-97, 40.5])]).toEqual(['West', 'East', undefined]);
  });
  it('has all fifty and the capital, each in one group, named as the outlines name them', () => {
    const all = Object.values(GROUPS).flat();
    expect([all.length, new Set(all).size]).toEqual([51, 51]);
    expect([stateName('new-mexico'), stateName('district-of-columbia')]).toEqual(['New Mexico', 'District of Columbia']);
  });
});

describe('which paths are for walking', () => {
  it('keeps a named trail that asks for a permit, and leaves out closed paths', () => {
    expect(pathOf({ highway: 'path', name: 'Half Dome Trail', access: 'permit' })).not.toBeNull();
    expect(pathOf({ highway: 'path', name: 'Half Dome Trail', foot: 'permit' })).not.toBeNull();
    expect([{ foot: 'permit' }, { access: 'permit' }, { access: 'permit', foot: 'yes' }, {}].map(asksPermit)).toEqual([true, true, false, false]);
    for (const t of [{ highway: 'path', access: 'permit' }, { highway: 'track', name: 'Mill Road', access: 'permit' }, { highway: 'path', name: 'Old Trail', access: 'private' }, { highway: 'path', name: 'Old Trail', foot: 'no' }]) expect(pathOf(t)).toBeNull();
  });
});
