import { describe, expect, it } from 'vitest';
import { addedAtEnd, cutTo, insertedAt, isClosed, lineOf, moved, removed, spotOn, stopsAlong, type Join } from './edit';
import { lineLength, type LngLat } from './join';

const at = (east: number, north: number): LngLat => [-123 + east / (111_320 * Math.cos((50 * Math.PI) / 180)), 50 + north / 111_320];
const straight: Join = (a, b) => [a, b];
/** 6 km east with a bend every 100 m. */
const trail = Array.from({ length: 61 }, (_, i) => at(i * 100, i % 2 ? 20 : 0));
const loop = [at(0, 0), at(2000, 0), at(2000, 2000), at(0, 2000), at(0, 0)];

describe('changing a route', () => {
  it('gives a picked trail points along it without changing its line', () => {
    const s = stopsAlong(trail);
    expect(s.points).toHaveLength(6);
    expect(s.legs).toHaveLength(6);
    expect(s.points[0]).toEqual(trail[0]);
    expect(s.points[5]).toEqual(trail[60]);
    expect(lineLength(lineOf(s))).toBeCloseTo(lineLength(trail), 0);
    for (const p of trail) expect(lineOf(s)).toContainEqual(p);
    expect(stopsAlong([at(0, 0), at(300, 0)]).points).toHaveLength(3);
  });

  it('moves a point and makes again only the stretches beside it', () => {
    const s = stopsAlong(trail);
    const p = at(2400, 900);
    const t = moved(s, 2, p, straight);
    expect(t.points[2]).toBe(p);
    expect(t.legs[2]).toEqual([p]);
    expect(t.legs[3]).toEqual([s.points[3]]);
    for (const k of [0, 1, 4, 5]) expect(t.legs[k]).toBe(s.legs[k]);
    // What it was given is untouched, so it can be undone.
    expect(s).toEqual(stopsAlong(trail));
    expect(moved(s, 0, p, straight).legs[0]).toEqual([p]);
  });

  it('takes a point away: an end is cut off, one between is passed by', () => {
    const s = stopsAlong(trail);
    expect(lineOf(removed(s, 5, straight)).at(-1)).toEqual(s.points[4]);
    const first = removed(s, 0, straight);
    expect(lineOf(first)[0]).toEqual(s.points[1]);
    expect(lineLength(lineOf(first))).toBeCloseTo(lineLength(trail) * 0.8, 0);
    const mid = removed(s, 2, straight);
    expect(mid.points).toHaveLength(5);
    expect(mid.legs[2]).toEqual([s.points[3]]);
  });

  it('adds a point on the line without changing it, and one past the end', () => {
    const s = stopsAlong(trail);
    const spot = spotOn(s, at(2050, 60))!;
    const t = insertedAt(s, spot);
    expect(t.points).toHaveLength(7);
    expect(t.legs).toHaveLength(7);
    expect(lineLength(lineOf(t))).toBeCloseTo(lineLength(trail), 0);
    expect(lineOf(addedAtEnd(s, at(7000, 0), straight)).at(-1)).toEqual(at(7000, 0));
  });

  it('cuts the route back when an end is put on the route itself', () => {
    const s = stopsAlong(trail);
    const spot = spotOn(s, at(3000, 0))!;
    const shorter = cutTo(s, spot, 'end'), later = cutTo(s, spot, 'start');
    expect(lineOf(shorter)[0]).toEqual(trail[0]);
    expect(lineOf(shorter).at(-1)).toEqual(spot.at);
    expect(lineOf(later)[0]).toEqual(spot.at);
    expect(lineLength(lineOf(shorter)) + lineLength(lineOf(later))).toBeCloseTo(lineLength(trail), 0);
    for (const t of [shorter, later]) expect(t.legs).toHaveLength(t.points.length);
  });

  it('drops the point next to a new end when the two would sit on top of each other', () => {
    const s = stopsAlong(trail);
    const p = s.points[3]!;
    for (const [end, off] of [['end', 80], ['start', -80]] as const) {
      const near = spotOn(s, [p[0] + off / 71_500, p[1]])!;
      const t = cutTo(s, near, end);
      expect(t.points).toHaveLength(end === 'end' ? 4 : 3);
      expect(t.points).not.toContainEqual(p);
      expect(t.legs).toHaveLength(t.points.length);
      expect(lineOf(t)).toContainEqual(p);
    }
  });

  it('keeps a loop closed when its start moves, and opens it when the start is taken away', () => {
    const s = stopsAlong(loop);
    expect(isClosed(s)).toBe(true);
    const t = moved(s, 0, at(-300, -300), straight);
    expect(isClosed(t)).toBe(true);
    expect(lineOf(t)[0]).toEqual(lineOf(t).at(-1));
    expect(isClosed(removed(s, 0, straight))).toBe(false);
  });

  it('finds the first or the last time a route passes a spot', () => {
    const there = { points: [at(0, 0), at(1000, 0), at(0, 0)], legs: [[at(0, 0)], [at(1000, 0)], [at(0, 0)]] };
    expect(spotOn(there, at(400, 0))!.leg).toBe(1);
    expect(spotOn(there, at(400, 0), true)!.leg).toBe(2);
  });
});
