// Area: maps
import { describe, expect, it } from 'vitest';
import { capFrames } from './frame-cap';

/** A map that wants a picture at every refresh, on a screen of `hz`, for a second; each picture holds the page for `busy` ms. */
function drawn(hz: number, { busy = 0, limits = 1 } = {}): number[] {
  const out: number[] = [];
  let asked = true;
  const map = { triggerRepaint: () => { asked = true; }, _render: (at: number) => { out.push(at); asked = true; return map; } };
  for (let i = 0; i < limits; i++) capFrames(map as never);
  let free = 0;
  for (let i = 1; i <= hz; i++) {
    const at = (i * 1000) / hz;
    if (!asked || at < free) continue;
    asked = false;
    const before = out.length;
    map._render(at);
    if (out.length > before) free = at + busy;
  }
  return out;
}

describe('at most about 60 pictures of the map a second', () => {
  it('draws every second refresh of a 120 Hz screen, evenly', () => {
    const at = drawn(120);
    expect(at).toHaveLength(60);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeCloseTo(1000 / 60, 5);
  });

  it('leaves slower screens their own rate', () => {
    expect(drawn(60)).toHaveLength(60);
    expect(drawn(90)).toHaveLength(90);
  });

  it('adds no wait after a picture that took long', () => {
    // 20 ms of work: the third refresh at 120 Hz, limit or not.
    expect(drawn(120, { busy: 20 })).toHaveLength(40);
  });

  it('can be set twice, as the frame timings do', () => {
    expect(drawn(120, { limits: 2 })).toEqual(drawn(120));
  });

  it('always draws a picture asked for at once', () => {
    let n = 0;
    const map: { triggerRepaint: () => void; _render: (at: number) => void } = { triggerRepaint: () => {}, _render: () => { n++; } };
    capFrames(map as never);
    map._render(1000);
    map._render(0);
    map._render(0);
    expect(n).toBe(3);
  });
});
