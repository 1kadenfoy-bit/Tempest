import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayStart, weekRange } from '../time/window';
import {
  DEFAULT_TIME_ZONE, formatAxisTime, formatClock, formatCursorTime, formatDuration, formatDateTime, formatDayLabel, formatHourOfDay, formatIsoDay,
  formatIssuedWeekday, formatTimeRange, formatWhen, onTimeZoneChange, placeTimeZone, setPhoneTimeZone, setShowUtc, setTimeZone, timeZone, zoneTag,
} from './format';

// A phone on UTC makes every zone's name appear; the cases that need another phone set it.
beforeEach(() => setPhoneTimeZone('UTC'));
afterEach(() => { setShowUtc(false); setTimeZone(DEFAULT_TIME_ZONE); setPhoneTimeZone(null); });

const FRI_5PM_UTC = new Date('2026-12-04T17:00:00Z');

describe('the clock follows the place', () => {
  it('starts on BC time and changes with the place', () => {
    expect(timeZone()).toBe('America/Vancouver');
    expect(setTimeZone('Europe/Zurich')).toBe(true);
    expect(timeZone()).toBe('Europe/Zurich');
    expect(formatCursorTime(FRI_5PM_UTC)).toBe('Fri 6 PM CET');
  });
  it('tells the app when the zone changes, and only then', () => {
    const seen: string[] = [];
    const stop = onTimeZoneChange((z) => seen.push(z));
    setTimeZone('Asia/Tokyo');
    setTimeZone('Asia/Tokyo');
    stop();
    setTimeZone('Europe/Zurich');
    expect(seen).toEqual(['Asia/Tokyo']);
  });
  it('ignores a name the browser does not know', () => {
    expect(setTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(timeZone()).toBe('America/Vancouver');
  });
  it('moves the day boundaries, the week strip, the axis and the hour of day', () => {
    setTimeZone('Europe/Zurich');
    // Zurich's Dec 4 starts at 23:00 UTC on Dec 3; Pacific's starts at 07:00 or 08:00 UTC.
    expect(dayStart(FRI_5PM_UTC).toISOString()).toBe('2026-12-03T23:00:00.000Z');
    const w = weekRange(FRI_5PM_UTC);
    expect(w.days[2]!.toISOString()).toBe('2026-12-03T23:00:00.000Z');
    expect(w.days).toHaveLength(7);
    expect(formatDayLabel(FRI_5PM_UTC, FRI_5PM_UTC)).toBe('Today');
    // 23:30 UTC is already Saturday in Zurich, still Friday in Vancouver.
    const late = new Date('2026-12-04T23:30:00Z');
    expect(formatDayLabel(late, FRI_5PM_UTC)).toBe('Sat 5');
    expect(formatAxisTime(new Date('2026-12-04T23:00:00Z'))).toBe('Sat 5'); // Kaden, Dec 15 2026 (Round 9): date at midnight
    expect(formatHourOfDay(FRI_5PM_UTC)).toBe(18);
    expect(formatIsoDay(late)).toBe('2026-12-05');
  });
  it('keeps a place in BC exactly as before', () => {
    setPhoneTimeZone('America/Vancouver');
    setTimeZone('America/Vancouver');
    expect(formatCursorTime(FRI_5PM_UTC)).toMatch(/^Fri \d+ (AM|PM)$/);
    expect(formatTimeRange(FRI_5PM_UTC, new Date('2026-12-06T17:00:00Z'))).toMatch(/^Fri \d+ (AM|PM) – Sun \d+ (AM|PM)$/);
    expect(formatWhen(FRI_5PM_UTC, FRI_5PM_UTC)).toMatch(/^\d+ (AM|PM)$/);
  });
});

describe('the zone\'s short name', () => {
  it('shows only when the clock differs from the phone\'s', () => {
    setPhoneTimeZone('Europe/Zurich');
    expect(zoneTag(FRI_5PM_UTC, 'Europe/Zurich')).toBe('');
    // Paris keeps the same clock as Zurich: nothing to say.
    expect(zoneTag(FRI_5PM_UTC, 'Europe/Paris')).toBe('');
    expect(zoneTag(FRI_5PM_UTC, 'Europe/London')).toBe('GMT');
  });
  it('uses the abbreviations people know where the browser has them', () => {
    expect(formatCursorTime(FRI_5PM_UTC, 'Europe/Zurich')).toBe('Fri 6 PM CET');
    expect(formatCursorTime(new Date('2026-07-10T17:00:00Z'), 'Europe/Zurich')).toBe('Fri 7 PM CEST');
    expect(formatCursorTime(FRI_5PM_UTC, 'America/Denver')).toBe('Fri 10 AM MST');
  });
  it('falls back to the offset where there is no abbreviation', () => {
    expect(formatCursorTime(FRI_5PM_UTC, 'Asia/Tokyo')).toBe('Sat 2 AM GMT+9');
    expect(formatCursorTime(FRI_5PM_UTC, 'Asia/Kathmandu')).toBe('Fri 10:45 PM GMT+5:45');
  });
  it('is named once on a range, and on a time that may be weeks away', () => {
    expect(formatTimeRange(FRI_5PM_UTC, new Date('2026-12-06T17:00:00Z'), 'Europe/Zurich')).toBe('Fri 6 PM – Sun 6 PM CET');
    expect(formatDateTime(new Date('2026-10-01T23:00:00Z'), 'Europe/Zurich')).toBe('Fri Oct 2, 1 AM CEST');
    expect(formatWhen(new Date('2026-12-05T17:00:00Z'), FRI_5PM_UTC, 'Europe/Zurich')).toBe('Sat 6 PM CET');
    expect(formatWhen(new Date('2026-12-04T18:00:00Z'), FRI_5PM_UTC, 'Europe/Zurich')).toBe('7 PM CET');
  });
  it('keeps a bulletin\'s time as issued, in its own zone', () => {
    // Issued 4 PM Pacific on Oct 1 (PDT), shown the same way from a pin in Zurich.
    setTimeZone('Europe/Zurich');
    expect(formatDateTime(new Date('2026-10-01T23:00:00Z'), 'America/Vancouver')).toBe('Thu Oct 1, 4 PM PDT');
  });
  it('reads an issued day\'s weekday the same wherever the phone is', () => {
    expect(formatIssuedWeekday('2026-12-04')).toBe('Fri');
  });
});

describe('the UTC setting', () => {
  it('shows every time in UTC, named, and goes back to the place', () => {
    setTimeZone('Europe/Zurich');
    expect(setShowUtc(true)).toBe(true);
    expect(setShowUtc(true)).toBe(false);
    expect(timeZone()).toBe('UTC');
    expect(placeTimeZone()).toBe('Europe/Zurich');
    expect(formatCursorTime(FRI_5PM_UTC)).toBe('Fri 5 PM UTC');
    expect(formatAxisTime(new Date('2026-12-04T00:00:00Z'))).toBe('Fri 4'); // Kaden, Dec 15 2026 (Round 9): date at midnight
    expect(formatHourOfDay(FRI_5PM_UTC)).toBe(17);
    expect(dayStart(FRI_5PM_UTC).toISOString()).toBe('2026-12-04T00:00:00.000Z');
    setShowUtc(false);
    expect(formatCursorTime(FRI_5PM_UTC)).toBe('Fri 6 PM CET');
  });
  it('tells the app when it switches', () => {
    const seen: string[] = [];
    const stop = onTimeZoneChange((z) => seen.push(z));
    setShowUtc(true);
    setShowUtc(false);
    stop();
    expect(seen).toEqual(['UTC', 'America/Vancouver']);
  });
  it('leaves a time given in an issuer\'s own zone as issued', () => {
    setShowUtc(true);
    // Built from the browser's own zone data, never BC's offset typed by hand.
    const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', hour: 'numeric', hour12: true }).format(FRI_5PM_UTC);
    const text = formatDateTime(FRI_5PM_UTC, 'America/Vancouver');
    expect(text.startsWith(`Fri Dec 4, ${hour}`)).toBe(true);
    expect(text).not.toContain('UTC');
  });
});

describe('route times', () => {
  it('gives arrival clock times in the place\'s time, long and short', () => {
    expect(formatClock(new Date('2026-12-04T09:40:00Z'), false, 'UTC')).toBe('9:40 AM');
    expect(formatClock(new Date('2026-12-04T13:05:00Z'), true, 'UTC')).toBe('1:05p');
  });
  it('gives durations to the nearest 5 minutes', () => {
    expect(formatDuration(0.7)).toBe('40 min');
    expect(formatDuration(3)).toBe('3 h');
    expect(formatDuration(5.33)).toBe('5 h 20 min');
  });
});
