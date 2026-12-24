// Area: maps
import { describe, expect, it } from 'vitest';
import { bookText, checkedText, doneOnes, emptyBook, hikeNumbers, isDay, MAX_HIKES, merged, nextTrip, readBook, savedOnes, walked, withHike, withoutHike, type SavedHike } from './saved';

// A made-up ridge: 2 km out, 200 m up.
const samples = Array.from({ length: 101 }, (_, i) => ({ lng: -123 + i * 0.0002745, lat: 50, d: i * 20, e: 1000 + i * 2, s: 12.34 }));
const hike = (over: Partial<SavedHike> = {}): SavedHike => ({
  id: 'a', name: 'Made-up Ridge', activity: 'hike', shape: 'out-and-back', via: '', edited: false,
  line: [[-123, 50], [-122.97255, 50]], out: null, stops: null, asDrawn: false, fromStart: true,
  places: [{ name: 'Made-up Peak', kind: 'peak', lng: -122.9726, lat: 50 }], samples, savedAt: 1000, changedAt: 1000, done: null, note: '', ground: null, plan: null, ...over,
});

describe('my hikes', () => {
  it('keeps what the heights were measured from, and drops one that does not add up', () => {
    const ground = { scan: 60, survey: 0, satellite: 40, treesOut: true };
    const back = (g: SavedHike['ground']) => readBook(bookText(withHike(emptyBook(), hike({ ground: g }))))!.book.hikes[0]!.ground;
    expect(back(ground)).toEqual(ground);
    expect(back({ ...ground, scan: 90 })).toBeNull();
  });

  it('walks an out-and-back there and back', () => {
    const { samples: all, turn } = walked(hike());
    expect(turn).toBe(100);
    expect(all).toHaveLength(201);
    expect(all[200]!.d).toBe(4000);
    const n = hikeNumbers(hike());
    expect(n.m).toBe(4000);
    expect(n.up).toBeCloseTo(200);
    expect(walked(hike({ shape: 'one-way' })).samples).toHaveLength(101);
  });

  it('keeps saved and completed hikes apart, the latest first', () => {
    let b = withHike(emptyBook(), hike());
    b = withHike(b, hike({ id: 'b', savedAt: 2000 }));
    b = withHike(b, hike({ id: 'c', done: '2026-10-01' }));
    b = withHike(b, hike({ id: 'd', done: '2026-12-01' }));
    expect(savedOnes(b).map((h) => h.id)).toEqual(['b', 'a']);
    expect(doneOnes(b).map((h) => h.id)).toEqual(['d', 'c']);
    b = withHike(b, hike({ done: '2026-12-22' }));
    expect(b.hikes).toHaveLength(4);
    expect(doneOnes(b)[0]!.id).toBe('a');
    expect(withoutHike(b, 'a').hikes).toHaveLength(3);
    expect(b.changes).toBe(5);
  });

  it('leads with the trip planned soonest from today on, and keeps its day, start and pace in the file', () => {
    const on = (id: string, day: string, start = 480, done: string | null = null) => hike({ id, plan: { day, start, pace: 'moderate' }, done });
    let b = [hike(), on('past', '2026-12-20'), on('late', '2027-01-03'), on('noon', '2026-12-27', 720), on('early', '2026-12-27', 420), on('walked', '2026-12-26', 480, '2026-12-22')].reduce(withHike, emptyBook());
    expect(nextTrip(b, '2026-12-23')!.id).toBe('early');
    expect(nextTrip(b, '2026-12-28')!.id).toBe('late');
    expect(nextTrip(b, '2027-02-01')).toBeNull();
    b = readBook(bookText(b))!.book;
    expect(nextTrip(b, '2026-12-23')!.plan).toEqual({ day: '2026-12-27', start: 420, pace: 'moderate' });
  });

  it('comes back from its file as it was', () => {
    const h = hike({ note: 'Snow till July', out: [[-123, 50], [-122.99, 50]], stops: { points: [[-123, 50], [-122.99, 50]], legs: [[[-123, 50]], [[-122.99, 50]]] } });
    const back = readBook(bookText(withHike(emptyBook(), h)))!;
    expect(back.skipped).toBe(0);
    const got = back.book.hikes[0]!;
    expect({ ...got, samples: [] }).toEqual({ ...h, samples: [] });
    expect(got.samples).toHaveLength(101);
    expect(got.samples[50]!.e).toBe(1100);
  });

  it('refuses a file that is not one, and leaves out hikes that are not right', () => {
    for (const bad of ['', 'null', '[]', '{}', '{"format":"tempest-hikes","version":2,"hikes":[]}']) expect(readBook(bad)).toBeNull();
    const file = JSON.parse(bookText(withHike(emptyBook(), hike()))) as { hikes: Record<string, unknown>[] };
    const good = file.hikes[0]!;
    const wrong = [
      { ...good, id: '../x' }, { ...good, id: 'l', line: [500, 50, 1, 1] }, { ...good, id: 'm', line: [1, 2] }, { ...good, id: 'n', samples: [1, 2, 3] },
      { ...good, id: 'o', shape: 'star' }, { ...good, id: 'p', line: ['a', 'b', 'c', 'd'] }, null, 'x',
    ];
    const r = readBook(JSON.stringify({ ...file, hikes: [good, ...wrong] }))!;
    expect(r.book.hikes.map((h) => h.id)).toEqual(['a']);
    expect(r.skipped).toBe(wrong.length);
    const odd = readBook(JSON.stringify({ ...file, hikes: [{ ...good, name: 'x'.repeat(5000), done: '2026-02-31', places: [{ name: 'p', kind: 'shop', lng: 0, lat: 0 }] }] }))!.book.hikes[0]!;
    expect(odd.name).toHaveLength(120);
    expect(odd.done).toBeNull();
    expect(odd.places).toEqual([]);
  });

  it('puts a backup with what is here: new ones added, the later change of the same hike kept', () => {
    const here = withHike(withHike(emptyBook(), hike({ changedAt: 5000, name: 'Newer here' })), hike({ id: 'b', changedAt: 10 }));
    const m = merged(here, [hike({ changedAt: 1000, name: 'Older' }), hike({ id: 'b', changedAt: 20, name: 'Newer there' }), hike({ id: 'c' })]);
    expect([m.added, m.updated]).toEqual([1, 1]);
    expect(m.book.hikes.map((h) => h.name)).toEqual(['Newer here', 'Newer there', 'Made-up Ridge']);
  });

  it('never makes a file it could not read back', () => {
    // Two full lists put together are over the limit: refused, not written.
    const short = samples.slice(0, 2);
    const many = (p: string) => Array.from({ length: MAX_HIKES * 0.75 }, (_, i) => hike({ id: `${p}${i}`, samples: short }));
    const both = merged({ ...emptyBook(), hikes: many('a') }, many('b')).book;
    expect(() => checkedText(both)).toThrow('full');
    expect(readBook(checkedText({ ...both, hikes: both.hikes.slice(0, MAX_HIKES) }))!.book.hikes).toHaveLength(MAX_HIKES);
    expect(() => checkedText(withHike(emptyBook(), hike({ samples: [samples[0]!, { ...samples[1]!, e: NaN }] })))).toThrow('unfit');
  });

  it('takes a time still to come as now, and refuses a distance no trip has', () => {
    const file = JSON.parse(bookText(withHike(emptyBook(), hike()))) as { hikes: Record<string, unknown>[] };
    const good = file.hikes[0]!;
    const r = readBook(JSON.stringify({ ...file, backedUpAt: 1e300, hikes: [{ ...good, savedAt: 1e300, changedAt: 9e15 }] }))!.book;
    for (const t of [r.backedUpAt!, r.hikes[0]!.savedAt, r.hikes[0]!.changedAt]) expect(t).toBeLessThanOrEqual(Date.now());
    const far = readBook(JSON.stringify({ ...file, hikes: [{ ...good, samples: [-123, 50, 0, 1000, 1, -122.9, 50, 1e308, 1000, 1] }] }))!;
    expect([far.book.hikes.length, far.skipped]).toEqual([0, 1]);
  });

  it('knows a real day', () => {
    expect(isDay('2026-12-22')).toBe(true);
    for (const d of ['2026-13-01', '2026-02-30', 'today', 20261222, '2026-1-1']) expect(isDay(d)).toBe(false);
  });
});
