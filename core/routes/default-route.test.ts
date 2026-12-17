// Area: routes
import { describe, expect, it } from 'vitest';
import { nearestPeak, pinPeakValley, valleyFloor } from './default-route';

// A cone 1,500 m high 4 km east of the pin, on ground falling 50 m per km to the west.
const PIN = { lng: -123, lat: 50 };
const kmE = 1 / (111.32 * Math.cos((50 * Math.PI) / 180));
const heightAt = (lng: number, lat: number) => {
  const x = (lng - PIN.lng) / kmE, y = (lat - PIN.lat) * 111.32;
  const cone = Math.max(0, 1500 - 400 * Math.hypot(x - 4, y));
  return 600 + 50 * x + cone;
};

describe('the route used when none is picked (Kaden, Dec 15 2026)', () => {
  it('climbs the nearest higher peak and comes down to the lowest ground near the pin', () => {
    const peaks = [{ name: 'Far', height: 3000, lng: PIN.lng + 12 * kmE, lat: PIN.lat }, { name: 'Cone', height: 2300, lng: PIN.lng + 4 * kmE, lat: PIN.lat }];
    expect(nearestPeak(PIN, 600, peaks)?.name).toBe('Cone');
    const v = valleyFloor(PIN, heightAt);
    expect(v.lng).toBeLessThan(PIN.lng);
    const r = pinPeakValley(PIN, peaks, heightAt, new Date('2026-12-16T16:00:00Z'))!;
    expect(r.fallback).toBe(true);
    expect(r.keys.map((k) => k.name)).toEqual(['Pin', 'Cone', 'Valley floor']);
    const top = r.points[r.keys[1]!.i]!;
    expect(top.e).toBeGreaterThan(1900);
    expect(r.points.at(-1)!.e).toBeLessThan(r.points[0]!.e);
    expect(r.points.at(-1)!.t.getTime()).toBeGreaterThan(r.points[0]!.t.getTime());
  });
  it('has none when no peak higher than the pin is near', () => {
    expect(pinPeakValley(PIN, [], heightAt, new Date())).toBeNull();
  });
});
