import { describe, expect, it } from 'vitest';
import { entryOf, findNames, FLAGS, namesOf, notesOf, squareOf, squaresIn, type HikeIndex, type HikeRow, type NamesFile } from './hike-files';
import { ANY, clampRange, GAIN_SLIDER, isStreet, LENGTH_SLIDER, listTrails, tripMetres, type ListAsk } from './list';
import { boundsOf, packLine, unpackLine } from './packed-line';
import type { LngLat } from './join';

const row = (over: Partial<HikeRow> & { line: LngLat[] }): HikeRow => {
  const { line, ...rest } = over;
  return { n: 'A hike', k: 'trail', s: 'out-and-back', m: 3000, d: 'easy', bk: 'parking', l: packLine(line), ...rest };
};
const rows: HikeRow[] = [
  // 3 km straight east of the middle: out and back, 6 km.
  row({ n: 'Garibaldi Lake', k: 'lake', v: ['Garibaldi Lake Trail'], c: 900, h: 5, p: 'Garibaldi Provincial Park', q: 'British Columbia', line: [[-123.0, 50.0], [-122.958, 50.0]] }),
  // A loop of about 2 km, 5 km north.
  row({ n: 'Lakeshore Loop', k: 'loop', s: 'loop', m: 2000, c: 120, line: [[-123.0, 50.045], [-122.993, 50.045], [-122.993, 50.05], [-123.0, 50.045]] }),
  // Far away, outside the view.
  row({ n: 'Howe Sound Crest Trail', s: 'one-way', m: 20_000, line: [[-123.2, 49.4], [-123.25, 49.6]] }),
  row({ n: 'Taylor Meadows', k: 'camp', m: 7000, line: [[-123.0, 50.0], [-122.98, 50.02]] }),
];
const hikes = rows.map((r, i) => entryOf(r, 2, i));
const ask = (over: Partial<ListAsk> = {}): ListAsk => ({ view: [-123.05, 49.98, -122.9, 50.06], centre: [-122.96, 50.0], length: ANY, gain: ANY, activity: 'any', ...over });
const names = (a: ListAsk) => listTrails(hikes, a).map((t) => t.name);

describe('a square of hikes', () => {
  it('keeps a line to about a metre as text, and its bounds without unpacking it', () => {
    const line: LngLat[] = [[-123.12345, 49.98765], [-123.1, 50.00001], [-52.61, 47.5]];
    expect(unpackLine(packLine(line))).toEqual(line);
    expect(boundsOf(packLine(line))).toEqual([-123.12345, 47.5, -52.61, 50.00001]);
  });
  it('reads a hike, doubles an out-and-back trip, and numbers it by its square', () => {
    expect(tripMetres(hikes[0]!)).toBe(6000);
    expect(tripMetres(hikes[1]!)).toBe(2000);
    expect(hikes[1]!.id).toBe(20_001);
    expect(squareOf(hikes[1]!.id)).toBe(2);
    expect(hikes[0]!.via).toEqual(['Garibaldi Lake Trail']);
    expect(hikes[0]!.line).toEqual([[-123.0, 50.0], [-122.958, 50.0]]);
  });
  it('says what to know before setting out', () => {
    expect(notesOf(FLAGS.rough | FLAGS.noDogs)).toEqual(['The start is on a rough road', 'No dogs']);
    expect(notesOf(0)).toEqual([]);
  });
  it('opens only a page on the web as the park’s own', () => {
    expect(entryOf(row({ u: 'javascript:alert(1)', line: [[0, 0], [1, 1]] }), 0, 0).url).toBe('');
  });
  it('names the squares a view touches, the middle one first', () => {
    expect(squaresIn([-123.3, 49.9, -122.9, 50.4])[0]).toBe('-124_50');
    expect(squaresIn([-123.3, 49.9, -122.9, 50.4]).sort()).toEqual(['-123_49', '-123_50', '-124_49', '-124_50']);
  });
});

describe('city streets', () => {
  // Kaden, Dec 24 2026: "cities need to be improved". Find offered Dunsmuir Street as a hike.
  it('are not offered as hikes, unless a place is at the end', () => {
    expect(isStreet({ name: 'Dunsmuir Street', kind: 'trail' })).toBe(true);
    expect(isStreet({ name: 'Boulevard Guillaume-Couture', kind: 'trail' })).toBe(true);
    expect(isStreet({ name: 'Seaside Greenway', kind: 'trail' })).toBe(false);
    expect(isStreet({ name: 'Marine Drive', kind: 'beach' })).toBe(false);
  });
});

describe('search', () => {
  const index: HikeIndex = { version: 1, map: '', made: '', hikes: 4, squares: ['-124_50', '-65_45', '-116_51'] };
  const file: NamesFile = { version: 1, words: ['Garibaldi Provincial Park', 'Fundy National Park'], hikes: [
    ['-124_50', [['Garibaldi Lake|Garibaldi Lake Campground', 0, 'lake', 186, 0], ['Panorama Ridge', 'from Rubble Creek', 'peak', 290, 0]]],
    ['-65_45', [['Lac Clair', 0, 'lake', 60, 1], ['Garibaldi', 0, 'peak', 60, 1]]],
  ] };
  const all = namesOf(file, index);
  const found = (q: string, near: LngLat = [-123, 50]) => findNames(all, q, near).map((h) => h.name);
  it('finds names by the start of each word, without accents or case, anywhere in Canada', () => {
    expect(found('gar lake')).toEqual(['Garibaldi Lake']);
    expect(found('GARIBÁLDI lake')).toEqual(['Garibaldi Lake']);
    expect(found('garibaldi lake trail')).toEqual(['Garibaldi Lake']);
    expect(found('ake')).toEqual([]);
    expect(found('lac')).toEqual(['Lac Clair']);
  });
  it('finds a hike by its park or its start too, its own name first', () => {
    expect(found('fundy')).toEqual(['Lac Clair', 'Garibaldi']);
    expect(found('rubble')).toEqual(['Panorama Ridge']);
    // The exact name, then names that begin with it, then hikes in a park of that name.
    expect(found('garibaldi')).toEqual(['Garibaldi', 'Garibaldi Lake', 'Panorama Ridge']);
  });
  it('gives what the row shows, and the number that opens it', () => {
    expect(findNames(all, 'panorama', [-123, 50])[0]).toEqual({ id: 1, name: 'Panorama Ridge', from: 'from Rubble Creek', kind: 'peak', trip: 29_000, where: 'Garibaldi Provincial Park' });
    expect(findNames(all, 'clair', [-123, 50])[0]!.id).toBe(10_000);
  });
});

describe('the list', () => {
  it('lists the hikes in the map area, closest first', () => {
    expect(names(ask())).toEqual(['Garibaldi Lake', 'Taylor Meadows', 'Lakeshore Loop']);
    expect(listTrails(hikes, ask(), 1).map((t) => t.name)).toEqual(['Garibaldi Lake']);
  });
  // Kaden, Dec 13: length and climb are two-sided sliders, not set bands ("Under 5 km", "5 to 10 km"), so these ask by range.
  it('filters by trip length', () => {
    expect(names(ask({ length: [0, 5000] }))).toEqual(['Lakeshore Loop']);
    expect(names(ask({ length: [5000, 10_000] }))).toEqual(['Garibaldi Lake']);
  });
  it('filters by where to, a camp being a hut too', () => {
    expect(names(ask({ activity: 'camp' }))).toEqual(['Taylor Meadows']);
    expect(names(ask({ activity: 'lake' }))).toEqual(['Garibaldi Lake']);
    const all = (['peak', 'hut', 'waterfall', 'pass', 'camp'] as const).map((k, i) => entryOf(row({ n: k, k, line: [[-123.0, 50.0], [-122.97, 50.03]] }), 0, i));
    const to = (activity: ListAsk['activity']) => listTrails(all, ask({ activity })).map((t) => t.name);
    expect(to('peak')).toEqual(['peak']);
    expect(to('camp')).toEqual(['hut', 'camp']);
    expect(to('falls')).toEqual(['waterfall']);
    expect(to('view')).toEqual(['pass']);
  });
  it('filters by climb, keeping only hikes whose climb is known', () => {
    expect(names(ask({ gain: [0, 500] }))).toEqual(['Lakeshore Loop']);
    expect(names(ask({ gain: [500, Infinity] }))).toEqual(['Garibaldi Lake']);
  });
  it('keeps the two ends of a slider on its steps and in order, the top end meaning no limit', () => {
    expect(clampRange(12_400, 3_600, LENGTH_SLIDER)).toEqual([4000, 12_000]);
    expect(clampRange(-500, 40_000, LENGTH_SLIDER)).toEqual([0, Infinity]);
    expect(clampRange(800, 800, GAIN_SLIDER)).toEqual([800, 800]);
  });
});
