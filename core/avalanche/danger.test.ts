import { describe, expect, it } from 'vitest';
import { DANGER_COLOURS, LEVELS, archiveDates, archivedAt, bulletinAt, firstForecastDay, historyAt, setAt, titleParts, dayAt, pastDays, highest, inkOn, localDate, mapValue, rating, ratingFor, ratingLabel, regionContains, seasonal, shownAt, type AvalancheData, type Bulletin, type BulletinDay, type ForecastRegion, warnedAt, warningInEffect } from './danger';

const day = (date: string, label: string, alp: string, tln: string, btl: string): BulletinDay => ({
  date, label, ratings: { alp: rating(alp), tln: rating(tln), btl: rating(btl) },
});

const bulletin = (days: BulletinDay[], over: Partial<Bulletin> = {}): Bulletin => ({
  id: 'p', areaId: 'a', title: 'Sea To Sky', owner: 'Avalanche Canada', forecaster: 'Avalanche Canada',
  issued: new Date('2026-12-01T00:00:00Z'), validUntil: new Date('2026-12-02T00:00:00Z'), timeZone: 'America/Vancouver',
  url: 'https://avalanche.ca/forecasts/p', highlights: '', confidence: null, summaries: [], problems: [], travelAdvice: [], notifications: [],
  days, ...over,
});

describe('danger scale', () => {
  it('uses the official colours for each level, as Avalanche Canada draws them', () => {
    expect(DANGER_COLOURS).toMatchObject({ low: '#50B848', moderate: '#FFF200', considerable: '#F7941E', high: '#ED1C24', extreme: '#231F20' });
    expect(DANGER_COLOURS.norating).toBe('#FFFFFF');
    expect(DANGER_COLOURS.earlyseason).toBe('#0072C6');
    expect(DANGER_COLOURS.spring).toBe('#0072C6');
    expect(LEVELS).toEqual({ low: 1, moderate: 2, considerable: 3, high: 4, extreme: 5 });
  });

  it('labels a level with its number and keeps the issuer’s words', () => {
    expect(ratingLabel(rating('considerable', 'Considerable'))).toBe('Considerable (3)');
    expect(ratingLabel(rating('earlyseason', 'Early Season'))).toBe('Early Season');
    expect(ratingLabel(rating('HIGH'))).toBe('High (4)');
    // An unknown word is not guessed into a level.
    expect(rating('purple', 'Purple')).toEqual({ value: 'norating', display: 'Purple' });
  });

  it('picks black or white text for legibility on each colour', () => {
    expect(inkOn('moderate')).toBe('#000000');
    expect(inkOn('low')).toBe('#000000');
    expect(inkOn('extreme')).toBe('#FFFFFF');
    expect(inkOn('earlyseason')).toBe('#FFFFFF');
    expect(inkOn('norating')).toBe('#000000');
  });

  it('takes the highest level of the three bands', () => {
    const d = day('2026-12-01', 'Monday', 'moderate', 'considerable', 'low');
    expect(highest(d.ratings)).toEqual({ rating: rating('considerable'), band: 'tln' });
    expect(ratingFor(d.ratings, 'btl')).toEqual({ rating: rating('low'), band: 'btl' });
    // Ties keep the higher band.
    expect(highest(day('x', 'x', 'high', 'high', 'low').ratings).band).toBe('alp');
    // No level at all: alpine as issued.
    expect(highest(day('x', 'x', 'norating', 'norating', 'norating').ratings).rating.value).toBe('norating');
  });
});

describe('which issued day applies', () => {
  const b = bulletin([
    day('2026-12-01', 'Tuesday', 'considerable', 'moderate', 'low'),
    day('2026-12-02', 'Wednesday', 'high', 'considerable', 'moderate'),
    day('2026-12-03', 'Thursday', 'moderate', 'moderate', 'low'),
  ]);

  it('matches the day in the bulletin’s own time zone', () => {
    // Late evening in BC on Dec 1 is Dec 2 in UTC: still Tuesday's rating.
    expect(localDate(new Date('2026-12-02T05:00:00Z'), 'America/Vancouver')).toBe('2026-12-01');
    expect(dayAt(b, new Date('2026-12-02T05:00:00Z'))).toMatchObject({ kind: 'day', index: 0 });
    expect(dayAt(b, new Date('2026-12-02T20:00:00Z'))).toMatchObject({ kind: 'day', index: 1 });
    expect(dayAt(b, new Date('2026-12-03T20:00:00Z'))).toMatchObject({ kind: 'day', index: 2 });
  });

  it('says no forecast beyond the third day and before the first', () => {
    expect(dayAt(b, new Date('2026-12-04T20:00:00Z'))).toEqual({ kind: 'none' });
    expect(dayAt(b, new Date('2026-11-30T20:00:00Z'))).toEqual({ kind: 'none' });
    expect(shownAt(b, new Date('2026-12-04T20:00:00Z'), 'highest')).toBeNull();
    expect(mapValue(b, new Date('2026-12-04T20:00:00Z'), 'highest')).toBe('none');
    expect(mapValue(undefined, new Date(), 'highest')).toBe('none');
  });

  it('colours by the chosen band', () => {
    const t = new Date('2026-12-02T20:00:00Z');
    expect(mapValue(b, t, 'highest')).toBe('high');
    expect(mapValue(b, t, 'tln')).toBe('considerable');
    expect(mapValue(b, t, 'btl')).toBe('moderate');
  });

  it('keeps a seasonal bulletin for as long as it is valid', () => {
    const s = bulletin([day('2026-10-02', 'Friday', 'earlyseason', 'earlyseason', 'earlyseason')], {
      issued: new Date('2026-10-01T23:00:00Z'), validUntil: new Date('2026-11-26T00:00:00Z'),
    });
    expect(seasonal(s)).toEqual(rating('earlyseason'));
    expect(seasonal(b)).toBeNull();
    expect(mapValue(s, new Date('2026-11-17T20:00:00Z'), 'alp')).toBe('earlyseason');
    expect(mapValue(s, new Date('2026-11-27T20:00:00Z'), 'alp')).toBe('none');
  });
});

describe('point in region', () => {
  const square: ForecastRegion = { id: 'r', bbox: [0, 0, 10, 10], geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]] } };
  it('finds points inside, outside and in holes', () => {
    expect(regionContains(square, 2, 2)).toBe(true);
    expect(regionContains(square, 5, 5)).toBe(false);
    expect(regionContains(square, 11, 5)).toBe(false);
  });
});

describe('bulletin titles', () => {
  it('names a many-region bulletin by its first two regions and a count, keeping the list', () => {
    const t = titleParts('Akamina-Badshot-Battle-Birkenhead');
    expect(t).toEqual({ short: 'Akamina, Badshot and 2 more regions', names: ['Akamina', 'Badshot', 'Battle', 'Birkenhead'] });
    expect(titleParts('Glacier')).toEqual({ short: 'Glacier', names: [] });
  });
});

describe('past days, as issued (Kaden, Dec 15 2026: history in the card)', () => {
  const now = bulletin([day('2026-12-16', 'Wednesday', 'moderate', 'low', 'low'), day('2026-12-17', 'Thursday', 'moderate', 'moderate', 'low')]);
  const old = (date: string, alp: string) => bulletin([day(date, 'x', alp, 'low', 'low'), day('2026-12-30', 'y', 'high', 'high', 'high')]);
  it('takes from each archived bulletin the day of the date asked, oldest first', () => {
    const past = pastDays(now, [
      { date: '2026-12-15', bulletin: old('2026-12-15', 'considerable') },
      { date: '2026-12-13', bulletin: old('2026-12-13', 'high') },
      { date: '2026-12-14', bulletin: null },
    ]);
    expect(past.map((d) => [d.date, d.ratings.alp.value])).toEqual([['2026-12-13', 'high'], ['2026-12-15', 'considerable']]);
  });
  it('never replaces a day the current bulletin covers, and the cursor finds past days', () => {
    expect(pastDays(now, [{ date: '2026-12-16', bulletin: old('2026-12-16', 'extreme') }])).toEqual([]);
    const past = pastDays(now, [{ date: '2026-12-15', bulletin: old('2026-12-15', 'considerable') }]);
    const d = dayAt(now, new Date('2026-12-15T20:00:00Z'), past);
    expect(d.kind === 'day' && d.day.ratings.alp.value).toBe('considerable');
    expect(dayAt(now, new Date('2026-12-15T20:00:00Z')).kind).toBe('none');
  });
});

// Kaden, Dec 18 2026: the map was blank on a BC evening (the new bulletins start tomorrow, and today was
// never taken from the archive); past days should show that day's whole report and its own forecast areas.
describe('past days from the archive, with their own forecast areas', () => {
  const square = (id: string, w: number, e: number): ForecastRegion => ({
    id, bbox: [w, 49, e, 50], geometry: { type: 'Polygon', coordinates: [[[w, 49], [e, 49], [e, 50], [w, 50], [w, 49]]] },
  });
  // Thursday evening: the current bulletins start Friday Dec 18, one area covering both halves.
  const now = bulletin([day('2026-12-18', 'Friday', 'high', 'considerable', 'moderate'), day('2026-12-19', 'Saturday', 'considerable', 'considerable', 'moderate')], { areaId: 'both' });
  const quebec = bulletin([day('2026-12-17', 'Thursday', 'low', 'low', 'low')], { areaId: 'qc', timeZone: 'America/New_York' });
  // Thursday, as archived: two areas, the west one at High.
  const west = bulletin([day('2026-12-17', 'Thursday', 'high', 'high', 'considerable')], { areaId: 'west', problems: [{ name: 'Storm Slab', elevations: [], aspects: [], slopes: [], likelihood: [], size: null, html: '' }] });
  const east = bulletin([day('2026-12-17', 'Thursday', 'moderate', 'low', 'low')], { areaId: 'east' });
  const data: AvalancheData = {
    regions: [square('both', -124, -122), square('qc', -66, -64)],
    bulletins: new Map([['both', now], ['qc', quebec]]),
    fetchedAt: new Date(), source: 'x',
    archive: new Map([['2026-12-17', { regions: [square('west', -124, -123), square('east', -123, -122)], bulletins: new Map([['west', west], ['east', east]]) }]]),
  };

  it('counts the first day from the BC bulletins, and asks for the three days before it', () => {
    expect(firstForecastDay(data)).toBe('2026-12-18');
    expect(archiveDates('2026-12-18')).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
  });

  it('uses the archived day before the current bulletins start, else the current ones', () => {
    const thursdayEvening = new Date('2026-12-18T05:00:00Z');
    expect(setAt(thursdayEvening, data)?.date).toBe('2026-12-17');
    expect(setAt(new Date('2026-12-18T20:00:00Z'), data)?.date).toBeNull();
    // A day the archive does not hold: the current bulletins (which say "No forecast").
    expect(setAt(new Date('2026-12-14T20:00:00Z'), data)?.date).toBeNull();
    const here = bulletinAt(-123.5, 49.5, data, thursdayEvening);
    expect(here?.region.id).toBe('west');
    expect(here?.bulletin?.problems.map((x) => x.name)).toEqual(['Storm Slab']);
    expect(dayAt(here!.bulletin!, thursdayEvening)).toMatchObject({ kind: 'day', day: { ratings: { alp: { value: 'high' } } } });
    expect(bulletinAt(-123.5, 49.5, data)?.region.id).toBe('both');
  });

  it('knows which bulletin a past day came from', () => {
    expect(archivedAt(-123.5, 49.5, '2026-12-17', data)).toBe(west);
    expect(archivedAt(-123.5, 49.5, '2026-12-16', data)).toBeNull();
    expect(archivedAt(-100, 49.5, '2026-12-17', data)).toBeNull();
  });

  it('takes each past day from the area that held the point that day', () => {
    expect(historyAt(-123.5, 49.5, now, data).map((d) => [d.date, d.ratings.alp.value])).toEqual([['2026-12-17', 'high']]);
    expect(historyAt(-122.5, 49.5, now, data).map((d) => [d.date, d.ratings.alp.value])).toEqual([['2026-12-17', 'moderate']]);
    expect(historyAt(-100, 49.5, now, data)).toEqual([]);
  });
});

// Kaden, Jan 1 2027: the warning's outline showed on days it was not about.
describe('a special public avalanche warning', () => {
  const area: ForecastRegion = { id: 'w', bbox: [-123, 49, -122, 50], geometry: { type: 'Polygon', coordinates: [[[-123, 49], [-122, 49], [-122, 50], [-123, 50], [-123, 49]]] } };
  const warnings = { areas: [area], issued: new Date('2026-12-23T21:00:00Z'), expiry: new Date('2027-01-04T23:00:00Z') };
  const data: AvalancheData = { regions: [], bulletins: new Map(), fetchedAt: new Date('2027-01-02T00:00:00Z'), source: 'Avalanche Canada', warnings };

  it('is in effect from its issue to its expiry only', () => {
    expect(warningInEffect(new Date('2026-12-23T20:00:00Z'), warnings)).toBe(false);
    expect(warningInEffect(new Date('2027-01-02T04:00:00Z'), warnings)).toBe(true);
    expect(warningInEffect(new Date('2027-01-04T23:00:00Z'), warnings)).toBe(false);
    expect(warningInEffect(new Date('2027-01-09T00:00:00Z'), { ...warnings, expiry: null })).toBe(true);
    expect(warningInEffect(new Date('2027-01-02T04:00:00Z'), { ...warnings, areas: [] })).toBe(false);
  });

  it('holds for points inside its area, while in effect', () => {
    expect(warnedAt(-122.5, 49.5, new Date('2027-01-02T04:00:00Z'), data)).toBe(true);
    expect(warnedAt(-121, 49.5, new Date('2027-01-02T04:00:00Z'), data)).toBe(false);
    expect(warnedAt(-122.5, 49.5, new Date('2027-01-06T04:00:00Z'), data)).toBe(false);
  });
});
