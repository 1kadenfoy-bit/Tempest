import { describe, expect, it } from 'vitest';
import { listTrails, nameMatches, parseTrails, tripMetres, type ListAsk, type TrailsFile } from './list';

const file: TrailsFile = {
  version: 1,
  trails: [
    // 3 km straight east of the middle: out and back, 6 km.
    ['Garibaldi Lake Trail', 3000, 1, [-123.0, 50.0, -122.958, 50.0]],
    // A loop of about 2 km, 5 km north.
    ['Lakeshore Loop', 2000, 0, [-123.0, 50.045, -122.993, 50.045, -122.993, 50.05, -123.0, 50.045]],
    // Far away, outside the view.
    ['Howe Sound Crest Trail', 20000, 0, [-123.2, 49.4, -123.25, 49.6]],
  ],
};
const trails = parseTrails(file);
const ask = (over: Partial<ListAsk> = {}): ListAsk => ({
  query: '', view: [-123.05, 49.98, -122.9, 50.06], centre: [-123.0, 50.0], length: 'any', gain: 'any', activity: 'any', climbOf: () => undefined, ...over,
});
const names = (a: ListAsk) => listTrails(trails, a).map((t) => t.name);

describe('the trails file', () => {
  it('reads lines, loops and campsites, and doubles an out-and-back trip', () => {
    expect(trails[0]!.shape).toBe('out-and-back');
    expect(tripMetres(trails[0]!)).toBe(6000);
    expect(trails[1]!.shape).toBe('loop');
    expect(tripMetres(trails[1]!)).toBe(2000);
    expect(trails[0]!.camp).toBe(true);
  });
});

describe('search', () => {
  it('finds names by the start of each word, without accents or case', () => {
    expect(nameMatches('gar lake', 'Garibaldi Lake Trail')).toBe(true);
    expect(nameMatches('GARIBÁLDI', 'Garibaldi Lake Trail')).toBe(true);
    expect(nameMatches('ake', 'Garibaldi Lake Trail')).toBe(false);
  });
  it('searches every trail when words are typed, not only the map area', () => {
    expect(names(ask({ query: 'howe' }))).toEqual(['Howe Sound Crest Trail']);
  });
});

describe('the list', () => {
  it('lists the trails in the map area, closest first', () => {
    expect(names(ask())).toEqual(['Garibaldi Lake Trail', 'Lakeshore Loop']);
  });
  it('filters by trip length', () => {
    expect(names(ask({ length: 'l5' }))).toEqual(['Lakeshore Loop']);
    expect(names(ask({ length: 'l10' }))).toEqual(['Garibaldi Lake Trail']);
  });
  it('filters by activity: camping keeps trails with a campsite', () => {
    expect(names(ask({ activity: 'camp' }))).toEqual(['Garibaldi Lake Trail']);
  });
  it('filters by climb once it is known', () => {
    expect(names(ask({ gain: 'g500' }))).toEqual([]);
    expect(names(ask({ gain: 'g500', climbOf: (t) => (t.name === 'Lakeshore Loop' ? 120 : 900) }))).toEqual(['Lakeshore Loop']);
  });
});
