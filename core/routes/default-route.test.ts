// Area: routes
import { describe, expect, it } from 'vitest';
import { nearestPeak, peakPinValley, valleyFloor } from './default-route';

// A cone 1,500 m high 4 km east of the pin, on ground falling 50 m per km to the west.
const PIN = { lng: -123, lat: 50 };
const kmE = 1 / (111.32 * Math.cos((50 * Math.PI) / 180));
const heightAt = (lng: number, lat: number) => {
  const x = (lng - PIN.lng) / kmE, y = (lat - PIN.lat) * 111.32;
  const cone = Math.max(0, 1500 - 400 * Math.hypot(x - 4, y));
  return 600 + 50 * x + cone;
};

describe('the route used when none is picked (Kaden, Dec 15 2026)', () => {
  // Kaden, Dec 22 2026: "It should actually go peak <- pin -> base" (it went pin, peak, valley floor).
  it('puts the pin between the nearest higher peak and the lowest ground near it', () => {
    const peaks = [{ name: 'Far', height: 3000, lng: PIN.lng + 12 * kmE, lat: PIN.lat }, { name: 'Cone', height: 2300, lng: PIN.lng + 4 * kmE, lat: PIN.lat }];
    expect(nearestPeak(PIN, 600, peaks)?.name).toBe('Cone');
    const v = valleyFloor(PIN, heightAt);
    expect(v.lng).toBeLessThan(PIN.lng);
    const r = peakPinValley(PIN, peaks, heightAt, new Date('2026-12-16T16:00:00Z'))!;
    expect(r.fallback).toBe(true);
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
  it('ends at the pin when the pin is already on the lowest ground', () => {
    const bowl = (lng: number, lat: number) => 600 + 300 * Math.hypot((lng - PIN.lng) / kmE, (lat - PIN.lat) * 111.32);
    const r = peakPinValley(PIN, [{ name: 'Rim', height: 1800, lng: PIN.lng + 4 * kmE, lat: PIN.lat }], bowl, new Date('2026-12-16T16:00:00Z'))!;
    expect(r.keys.map((k) => k.name)).toEqual(['Rim', 'Pin']);
    expect(r.startAt).toBe(r.points.length - 1);
  });
  it('has none when no peak higher than the pin is near', () => {
    expect(peakPinValley(PIN, [], heightAt, new Date())).toBeNull();
  });
});
