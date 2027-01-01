import { expect, it } from 'vitest';
import { badWords, blank, impossible, judge, type Seen } from './check';

const good: Seen = { wrong: [], errors: [], sources: [], readyMs: 900, fps: 50, worstMs: 80, interrupted: false };

it('calls a feature fine, slow, broken, or held up by its source', () => {
  expect(judge('Wind', good).verdict).toBe('fine');
  expect(judge('Wind', { ...good, readyMs: 8000 })).toEqual({ feature: 'Wind', verdict: 'slow', said: ['ready after 8.0 s'] });
  expect(judge('Wind', { ...good, wrong: ['no value'] }).verdict).toBe('bug');
  expect(judge('Wind', { ...good, wrong: ['no value'], sources: ['api.example.org'] }).verdict).toBe('source');
  expect(judge('Wind', { ...good, errors: ['TypeError'], sources: ['api.example.org'] }).verdict).toBe('bug');
  expect(judge('Wind', { ...good, wrong: ['no value'], interrupted: true }).verdict).toBe('skipped');
});

it('finds words and values that cannot be meant', () => {
  expect(badWords('Wind NaN km/h, gusts undefined, NaN')).toEqual(['NaN', 'undefined']);
  expect(badWords('Banana, 12 km/h')).toEqual([]);
  expect(impossible('temperature', '−12', '°C')).toBeNull();
  expect(impossible('temperature', '212', '°C')).toBe('shows 212 °C');
  expect(impossible('temperature', '100', '°F')).toBeNull();
  expect(impossible('wind', '—', 'km/h')).toBeNull();
});

it('tells an empty map from a drawn one', () => {
  expect(blank([10, 10, 10, 255, 12, 11, 10, 255])).toBe(true);
  expect(blank([10, 10, 10, 255, 90, 11, 10, 255])).toBe(false);
});
