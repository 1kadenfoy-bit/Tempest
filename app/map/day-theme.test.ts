// Area: maps
import { describe, expect, it } from 'vitest';
import { mapThemeAt } from './day-theme';

const TUSK = { lng: -123.0429, lat: 49.9747 };

describe('the map by day in the dark look', () => {
  it('is the light map while the sun is up, and dark at night', () => {
    // Dec 24 at The Black Tusk: the sun is up from about 8:05 AM to 4:15 PM.
    expect(mapThemeAt('dark', new Date('2026-12-24T20:00:00Z'), TUSK)).toBe('light');
    expect(mapThemeAt('dark', new Date('2026-12-25T02:00:00Z'), TUSK)).toBe('dark');
    expect(mapThemeAt('dark', new Date('2026-12-24T15:30:00Z'), TUSK)).toBe('dark');
  });
  it('stays light at night in the light look', () => {
    expect(mapThemeAt('light', new Date('2026-12-25T08:00:00Z'), TUSK)).toBe('light');
  });
});
