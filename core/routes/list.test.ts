import { describe, expect, it } from 'vitest';
import { ANY, clampRange, GAIN_SLIDER, LENGTH_SLIDER, listTrails, nameMatches, parseTrails, tripMetres, type ListAsk, type TrailsFile } from './list';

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
  query: '', view: [-123.05, 49.98, -122.9, 50.06], centre: [-123.0, 50.0], length: ANY, gain: ANY, activity: 'any', climbOf: () => undefined, ...over,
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

describe('city streets', () => {
  // Kaden, Dec 24 2026: "cities need to be improved". Find offered Dunsmuir Street as a hike.
  it('are not offered as hikes, but typing the name finds them', () => {
    const town = parseTrails({ version: 1, trails: [['Dunsmuir Street', 900, 0, [-123.0, 50.0, -122.99, 50.0]], ['Seaside Greenway', 900, 0, [-123.0, 50.0, -122.99, 50.0]]] });
    expect(listTrails(town, ask()).map((t) => t.name)).toEqual(['Seaside Greenway']);
    expect(listTrails(town, ask({ query: 'dunsmuir' })).map((t) => t.name)).toEqual(['Dunsmuir Street']);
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
  // Kaden, Dec 13: length and climb are two-sided sliders, not set bands ("Under 5 km", "5 to 10 km"), so these ask by range.
  it('filters by trip length', () => {
    expect(names(ask({ length: [0, 5000] }))).toEqual(['Lakeshore Loop']);
    expect(names(ask({ length: [5000, 10_000] }))).toEqual(['Garibaldi Lake Trail']);
  });
  it('filters by activity: camping keeps trails with a campsite', () => {
    expect(names(ask({ activity: 'camp' }))).toEqual(['Garibaldi Lake Trail']);
  });
  it('filters by climb once it is known', () => {
    expect(names(ask({ gain: [0, 500] }))).toEqual([]);
    expect(names(ask({ gain: [0, 500], climbOf: (t) => (t.name === 'Lakeshore Loop' ? 120 : 900) }))).toEqual(['Lakeshore Loop']);
  });
  it('keeps the two ends of a slider on its steps and in order, the top end meaning no limit', () => {
    expect(clampRange(12_400, 3_600, LENGTH_SLIDER)).toEqual([4000, 12_000]);
    expect(clampRange(-500, 40_000, LENGTH_SLIDER)).toEqual([0, Infinity]);
    expect(clampRange(800, 800, GAIN_SLIDER)).toEqual([800, 800]);
  });
});

describe('hikes over several trails', () => {
  // The same trails, and a hike to a peak over two of them, 4 km north-east (Kaden, Dec 12: hikes made of several trails).
  const withHikes = parseTrails({ ...file, hikes: [['The Black Tusk', 4000, 'peak', ['Garibaldi Lake Trail', 'Black Tusk Trail'], [-123.0, 50.0, -122.97, 50.03]]] });
  const hikeNames = (a: ListAsk) => listTrails(withHikes, a).map((t) => t.name);

  it('reads them after the trails, out and back, with the trails they follow', () => {
    const h = withHikes[3]!;
    expect(h.name).toBe('The Black Tusk');
    expect(h.place).toBe('peak');
    expect(h.via).toEqual(['Garibaldi Lake Trail', 'Black Tusk Trail']);
    expect(h.shape).toBe('out-and-back');
    expect(withHikes[0]!.place).toBeNull();
  });

  it('filters by where to: a peak, a lake, or a camp, which a hut is too', () => {
    const all = parseTrails({ ...file, hikes: (['peak', 'lake', 'hut'] as const).map((kind) => [`To a ${kind}`, 4000, kind, [], [-123.0, 50.0, -122.97, 50.03]]) });
    const to = (activity: ListAsk['activity']) => listTrails(all, ask({ activity })).map((t) => t.name);
    expect(to('peak')).toEqual(['To a peak']);
    expect(to('lake')).toEqual(['To a lake']);
    expect(to('camp')).toEqual(['To a hut', 'Garibaldi Lake Trail']);
  });

  it('lists hikes before single trails, and finds them by name', () => {
    expect(hikeNames(ask())[0]).toBe('The Black Tusk');
    expect(hikeNames(ask({ query: 'tusk' }))).toEqual(['The Black Tusk']);
  });
});
