// Area: weather
import { describe, expect, it } from 'vitest';
import { moonDay, moonPhase, moonPosition, phaseName, sunDay, sunPosition } from './astro';

// Expected values (looked up Dec 12, 2026): Vancouver (49.28 N 123.12 W) has
// 8 h 11 min of daylight on the winter solstice, sunrise about 8:05 AM and
// sunset about 4:16 PM; the moon's phases of December 2026 are from the US
// Naval Observatory's table (new Dec 9 00:52 UTC, first quarter Dec 17 05:43,
// full Dec 24 01:28, last quarter Dec 30 18:59).
const VAN = { lat: 49.28, lon: -123.12 };
const near = (d: Date | null, iso: string, minutes = 2) => {
  expect(d).not.toBeNull();
  expect(Math.abs(d!.getTime() - new Date(iso).getTime()) / 60_000).toBeLessThan(minutes);
};

describe('sunDay', () => {
  it('winter solstice in Vancouver: 8:05 AM to 4:16 PM', () => {
    const s = sunDay(new Date('2026-12-21T08:00:00Z'), VAN.lat, VAN.lon);
    near(s.rise, '2026-12-21T16:05:00Z');
    near(s.set, '2026-12-22T00:16:00Z');
    expect(s.daylightHours).toBeGreaterThan(8.1);
    expect(s.daylightHours).toBeLessThan(8.3);
    expect(s.noonAltitude).toBeCloseTo(17.3, 0);
    expect(s.firstLight!.getTime()).toBeLessThan(s.rise!.getTime());
    expect(s.lastLight!.getTime()).toBeGreaterThan(s.set!.getTime());
  });

  it('summer solstice in Vancouver: 5:07 AM to 9:21 PM', () => {
    const s = sunDay(new Date('2026-06-21T07:00:00Z'), VAN.lat, VAN.lon);
    near(s.rise, '2026-06-21T12:07:00Z');
    near(s.set, '2026-06-22T04:21:00Z', 3);
  });

  it('polar night in Svalbard: no rise, no set, says so', () => {
    const s = sunDay(new Date('2026-12-21T00:00:00Z'), 78.2, 15.6);
    expect(s.rise).toBeNull();
    expect(s.set).toBeNull();
    expect(s.allDay).toBe('down');
    expect(s.daylightHours).toBe(0);
  });
});

describe('moon', () => {
  it('finds the phases of December 2026', () => {
    // New moon Dec 9, first quarter Dec 17, full Dec 24, last quarter Dec 30 (UTC).
    expect(moonPhase(new Date('2026-12-09T01:00Z')).name).toBe('New moon');
    expect(moonPhase(new Date('2026-12-17T00:00Z')).name).toBe('First quarter');
    expect(moonPhase(new Date('2026-12-24T01:00Z')).lit).toBeGreaterThan(0.99);
    expect(moonPhase(new Date('2026-12-31T00:00Z')).name).toBe('Last quarter');
    expect(moonPhase(new Date('2026-12-20T00:00Z')).name).toBe('Waxing gibbous');
  });

  it('names every part of the cycle', () => {
    expect([0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].map(phaseName)).toEqual([
      'New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
    ]);
  });

  it('rises and sets within the day near first quarter', () => {
    const m = moonDay(new Date('2026-12-17T08:00:00Z'), VAN.lat, VAN.lon);
    // A first-quarter moon rises around midday and sets around midnight.
    expect(m.rise).not.toBeNull();
    const riseHourLocal = (m.rise!.getUTCHours() + 24 - 8) % 24;
    expect(riseHourLocal).toBeGreaterThanOrEqual(10);
    expect(riseHourLocal).toBeLessThanOrEqual(14);
  });
});

describe('directions', () => {
  it('the sun rises in the south-east and sets in the south-west in December, stands due south at noon', () => {
    const s = sunDay(new Date('2026-12-21T08:00:00Z'), VAN.lat, VAN.lon);
    // About 126° and 234° at 49° N on the solstice.
    expect(sunPosition(s.rise!, VAN.lat, VAN.lon).azimuth).toBeGreaterThan(122);
    expect(sunPosition(s.rise!, VAN.lat, VAN.lon).azimuth).toBeLessThan(130);
    expect(sunPosition(s.set!, VAN.lat, VAN.lon).azimuth).toBeGreaterThan(230);
    expect(sunPosition(s.set!, VAN.lat, VAN.lon).azimuth).toBeLessThan(238);
    expect(sunPosition(s.noon, VAN.lat, VAN.lon).azimuth).toBeCloseTo(180, 0);
  });

  it('the summer sun rises in the north-east', () => {
    const s = sunDay(new Date('2026-06-21T07:00:00Z'), VAN.lat, VAN.lon);
    const az = sunPosition(s.rise!, VAN.lat, VAN.lon).azimuth;
    expect(az).toBeGreaterThan(48);
    expect(az).toBeLessThan(56);
  });

  it('gives the moon a compass direction', () => {
    const p = moonPosition(new Date('2026-12-24T08:00:00Z'), VAN.lat, VAN.lon);
    // The full moon near local midnight stands high in the south.
    expect(p.azimuth).toBeGreaterThan(150);
    expect(p.azimuth).toBeLessThan(210);
    expect(p.altitude).toBeGreaterThan(40);
  });
});
