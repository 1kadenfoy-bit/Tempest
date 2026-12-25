// Area: maps
import { describe, expect, it } from 'vitest';
import { loadsAgain, type Lost } from './lost-graphics';

const NOW = 1_800_000_000_000;
const lost = (change: Partial<Lost> = {}): Lost => ({ hidden: false, saving: false, away: false, restored: true, emptyFor: 0, before: [], now: NOW, ...change });

describe('loading again after the phone took the drawing away', () => {
  it('does so at once on the Map tab', () => {
    expect(loadsAgain(lost())).toBe(true);
    expect(loadsAgain(lost({ restored: false }))).toBe(true);
  });
  it('waits while out of sight and while an area is being saved', () => {
    expect(loadsAgain(lost({ hidden: true }))).toBe(false);
    expect(loadsAgain(lost({ saving: true, restored: false, emptyFor: 60_000 }))).toBe(false);
  });
  it('leaves Find and an open trip alone, unless the map stays empty', () => {
    expect(loadsAgain(lost({ away: true, emptyFor: 60_000 }))).toBe(false);
    expect(loadsAgain(lost({ away: true, restored: false, emptyFor: 1000 }))).toBe(false);
    expect(loadsAgain(lost({ away: true, restored: false, emptyFor: 5000 }))).toBe(true);
  });
  it('stops after three times in ten minutes', () => {
    expect(loadsAgain(lost({ before: [NOW - 500_000, NOW - 60_000] }))).toBe(true);
    expect(loadsAgain(lost({ before: [NOW - 500_000, NOW - 60_000, NOW - 5000] }))).toBe(false);
    expect(loadsAgain(lost({ before: [NOW - 700_000, NOW - 60_000, NOW - 5000] }))).toBe(true);
  });
});
