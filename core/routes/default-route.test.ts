// Area: routes
import { describe, expect, it } from 'vitest';
import { peakPinValley, slopeOf } from './default-route';

// A cone 1,500 m high 3 km east of the pin, on ground falling 50 m per km to a stream 1.5 km west.
const PIN = { lng: -123, lat: 50 };
const kmE = 1 / (111.32 * Math.cos((50 * Math.PI) / 180));
const heightAt = (lng: number, lat: number) => {
  const x = (lng - PIN.lng) / kmE, y = (lat - PIN.lat) * 111.32;
  const cone = Math.max(0, 1500 - 400 * Math.hypot(x - 3, y));
  return 600 + 50 * Math.abs(x + 1.5) + 10 * y + cone;
};
const CONE = { name: 'Cone', height: 2300, lng: PIN.lng + 3 * kmE, lat: PIN.lat };
const HIGHER = { name: 'Higher', height: 3000, lng: PIN.lng + 5 * kmE, lat: PIN.lat };
const START = new Date('2026-12-16T16:00:00Z');

describe('the route used when none is picked (Kaden, Dec 15 2026)', () => {
  // Kaden, Dec 22 2026: "It should actually go peak <- pin -> base" (it went pin, peak, valley floor).
  it('puts the pin between the top over it and the stream under it', () => {
    const slope = slopeOf(PIN, [HIGHER, CONE], heightAt)!;
    expect(slope.peak).toMatchObject({ name: 'Cone' });
    const r = peakPinValley(PIN, slope, heightAt, START)!;
    expect(r.fallback).toBe(true);
    expect(r.name).toBe('Nearest peak, pin, valley');
    expect(r.keys.map((k) => k.name)).toEqual(['Cone', 'Pin', 'Valley floor']);
    const top = r.points[0]!;
    expect(top.e).toBeGreaterThan(1900);
    const mid = r.points[r.startAt!]!;
    expect(r.keys[1]!.i).toBe(r.startAt);
    expect(Math.hypot((mid.lng - PIN.lng) / kmE, (mid.lat - PIN.lat) * 111.32)).toBeLessThan(0.05);
    expect(r.points.at(-1)!.e).toBeLessThan(mid.e);
    // You leave the pin at the start time, and get to both ends later.
    expect(mid.t.toISOString()).toBe('2026-12-16T16:00:00.000Z');
    expect(top.t.getTime()).toBeGreaterThan(mid.t.getTime());
    expect(r.points.at(-1)!.t.getTime()).toBeGreaterThan(mid.t.getTime());
  });
  it('calls a top with no name on the map Peak', () => {
    expect(slopeOf(PIN, [], heightAt)!.peak).toMatchObject({ name: 'Peak' });
  });
  // Kaden, Dec 26 2026: "it should just have the pin be at the peak or valley" (it went on to a higher peak, or a lower valley).
  it('starts at the pin when the pin is on the peak', () => {
    const slope = slopeOf(CONE, [HIGHER, CONE], heightAt)!;
    expect(slope.peak).toBe('here');
    const r = peakPinValley(CONE, slope, heightAt, START)!;
    expect(r.keys.map((k) => k.name)).toEqual(['Pin', 'Valley floor']);
    expect(r.startAt).toBe(0);
    expect(r.name).toBe('Pin on the peak, valley');
  });
  it('ends at the pin when the pin is in the valley', () => {
    const low = { lng: PIN.lng - 1.5 * kmE, lat: PIN.lat };
    const slope = slopeOf(low, [CONE], heightAt)!;
    expect(slope.valley).toBe('here');
    const r = peakPinValley(low, slope, heightAt, START)!;
    expect(r.keys.map((k) => k.name)).toEqual(['Cone', 'Pin']);
    expect(r.startAt).toBe(r.points.length - 1);
  });
  // Until Dec 26 2026 this was "no named peak near"; the ground decides now, so a plain has none.
  it('has none where no mountain stands', () => {
    expect(slopeOf(PIN, [], (lng) => 100 + 5 * (lng - PIN.lng))).toBeNull();
  });
});
