import { describe, expect, it } from 'vitest';
import { groundText, shareOf, treesAlong, type Ground } from './ground';

const all = (g: Ground, n = 60): Ground[] => Array.from({ length: n }, () => g);
const flat = (h: number, n = 60) => Array.from({ length: n }, () => h);

describe('taking the trees out of a route’s heights', () => {
  it('uses the bare ground whole under tall forest, and keeps the satellite on open ground', () => {
    expect(treesAlong(flat(1025), flat(1000), all('satellite'), 10)[30]).toBe(25);
    expect(treesAlong(flat(1003), flat(1000), all('satellite'), 10)[30]).toBe(0);
    // Halfway through the blend: 7 m over takes off half of it.
    expect(treesAlong(flat(1007), flat(1000), all('satellite'), 10)[30]).toBeCloseTo(3.5);
  });

  it('never raises the ground where the tree-free model is the higher one', () => {
    expect(treesAlong(flat(990), flat(1000), all('satellite'), 10)[30]).toBe(0);
  });

  it('leaves surveyed ground, and ground the model lacks, as they are', () => {
    const kinds = [...all('satellite', 30), ...all('scan', 30)];
    const off = treesAlong(flat(1025), flat(1000), kinds, 10);
    expect([off[10], off[40]]).toEqual([25, 0]);
    expect(treesAlong(flat(1025), flat(1000).map(() => null), all('satellite'), 10)[30]).toBe(0);
  });

  it('does not turn one odd pixel into a dip in the trail', () => {
    const h = flat(1000);
    h[30] = 1030;
    expect(Math.max(...treesAlong(h, flat(1000), all('satellite'), 10))).toBeLessThan(1);
  });
});

describe('what the card says about the heights', () => {
  it('gives whole percents that add to 100', () => {
    const s = shareOf([...all('scan', 1), ...all('survey', 1), ...all('satellite', 1)]);
    expect(s.scan + s.survey + s.satellite).toBe(100);
    expect(shareOf(all('scan'))).toEqual({ scan: 100, survey: 0, satellite: 0 });
  });

  it('names what was measured, and says when the treetops may still be in', () => {
    expect(groundText({ scan: 100, survey: 0, satellite: 0, treesOut: false })).toBe('Detailed ground survey.');
    expect(groundText({ scan: 72, survey: 0, satellite: 28, treesOut: true })).toBe('Detailed ground survey: 72%. Satellite, with the trees estimated out: 28%.');
    expect(groundText({ scan: 0, survey: 0, satellite: 100, treesOut: false })).toBe('Satellite, which can read the treetops.');
  });
});
