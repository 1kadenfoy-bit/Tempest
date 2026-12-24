// Area: maps
import { describe, expect, it } from 'vitest';
import { viewAfterCrash, type OpenView } from './last-view';

const NOW = 1_800_000_000_000;
const view: OpenView = { center: [-122.95, 50.11], zoom: 15.2, pitch: 64, bearing: 30, pin: { lng: -122.95, lat: 50.11, kind: 'dropped', name: 'Whistler' }, at: NOW - 5000, back: 0 };
const noted = (change: Partial<OpenView> = {}) => JSON.stringify({ ...view, ...change });

describe('where the app opens after a crash', () => {
  it('goes back to the view noted a moment ago, pin and all', () => {
    expect(viewAfterCrash(noted(), NOW)).toEqual(view);
  });
  it('opens as usual with no note, an old one, or one it cannot read', () => {
    for (const n of [null, 'x', '{}', noted({ at: NOW - 3_600_000 }), noted({ zoom: null as never })]) expect(viewAfterCrash(n, NOW)).toBeNull();
  });
  it('does not go back to a view that ended it twice in a row', () => {
    expect(viewAfterCrash(noted({ back: NOW - 20_000 }), NOW)).toBeNull();
    expect(viewAfterCrash(noted({ back: NOW - 300_000 }), NOW)).not.toBeNull();
  });
});
