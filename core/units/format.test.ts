import { describe, expect, it } from 'vitest';
import { formatCursorTime, formatDegrees, formatElevation, formatHalfHours, formatRelative, formatTemp, formatWhen } from './format';

describe('formatting', () => {
  it('gives hours to the nearest half, and says when there is only a little', () => {
    expect([6, 6.3, 0.5, 1.7, 0.1, 0].map(formatHalfHours)).toEqual(['6', '6½', '½', '1½', '<½', '0']);
  });
  it('formats elevation with a thousands separator', () => {
    expect(formatElevation(1180.4)).toBe('1,180 m');
    expect(formatElevation(12)).toBe('12 m');
  });
  it('formats the cursor time in BC time', () => {
    // tz data 2026e: BC stays on UTC-7 from November 2026 (permanent daylight
    // time), so 00:00 UTC on Sat 14 Nov is 5 PM Friday in Vancouver.
    expect(formatCursorTime(new Date('2026-11-14T00:00:00Z'))).toBe('Fri 5 PM');
    expect(formatCursorTime(new Date('2026-11-14T00:30:00Z'))).toBe('Fri 5:30 PM');
  });
  it('formats time relative to now', () => {
    const now = new Date('2026-11-13T19:00:00Z');
    expect(formatRelative(new Date('2026-11-14T01:00:00Z'), now)).toBe('in 6 h');
    expect(formatRelative(now, now)).toBe('now');
    expect(formatRelative(new Date('2026-11-13T16:00:00Z'), now)).toBe('3 h ago');
    expect(formatRelative(new Date('2026-11-16T19:00:00Z'), now)).toBe('in 3 d');
  });
});

import { formatAxisTime, formatCm, formatDayLabel, formatMm, formatRate } from './format';

describe('amounts and labels', () => {
  it('formats rates and amounts', () => {
    expect(formatRate(2.44)).toBe('2.4 mm/h');
    expect(formatMm(12.4)).toBe('12 mm');
    expect(formatMm(0.42)).toBe('0.4 mm');
    expect(formatCm(21.2)).toBe('21 cm');
  });
  it('labels the chart axis and week days in BC time', () => {
    // 07:00 UTC is midnight in BC (UTC-7).
    expect(formatAxisTime(new Date('2026-11-14T07:00:00Z'))).toBe('Sat 14'); // Kaden, Dec 15 2026 (Round 9 comment): the date at each midnight
    expect(formatAxisTime(new Date('2026-11-14T19:00:00Z'))).toBe('12 PM');
    const today = new Date('2026-11-15T20:00:00Z');
    expect(formatDayLabel(new Date('2026-11-15T10:00:00Z'), today)).toBe('Today');
    expect(formatDayLabel(new Date('2026-11-13T10:00:00Z'), today)).toBe('Fri 13');
  });
});

import { formatSpan } from './format';
describe('spans', () => {
  it('reads hours, then days from 3 days', () => {
    expect(formatSpan(6)).toBe('6 h');
    expect(formatSpan(24)).toBe('24 h');
    expect(formatSpan(84)).toBe('3.5 d');
    expect(formatSpan(72)).toBe('3 d');
  });
});

describe('temperature', () => {
  it('uses a real minus, no "−0", and a plus in summaries', () => {
    expect(formatTemp(-0.6)).toBe('−1 °C');
    expect(formatTemp(-0.4)).toBe('0 °C');
    expect(formatDegrees(2.2)).toBe('+2°');
    expect(formatDegrees(-5)).toBe('−5°');
    expect(formatDegrees(3, false)).toBe('3°');
  });
});

describe('when', () => {
  it('drops the weekday on the same day', () => {
    const ref = new Date('2026-11-14T01:00:00Z'); // Fri evening in BC
    expect(formatWhen(new Date('2026-11-14T00:00:00Z'), ref, 'America/Vancouver')).toMatch(/^\d+ PM$/);
    expect(formatWhen(new Date('2026-11-14T18:00:00Z'), ref, 'America/Vancouver')).toMatch(/^Sat \d+ AM$/);
  });
});

import { formatDateTime } from './format';
describe('formatDateTime', () => {
  it('names the date for times that may be weeks away', () => {
    expect(formatDateTime(new Date('2026-10-01T23:00:00Z'), 'America/Vancouver')).toBe('Thu Oct 1, 4 PM');
  });
});

import { formatCalendarDay } from './format';
describe('calendar days', () => {
  it('reads a day stored as midnight UTC as that day, wherever the phone is', () => {
    expect(formatCalendarDay(new Date(Date.UTC(2026, 11, 3)))).toBe('Dec 3, 2026');
  });
});
