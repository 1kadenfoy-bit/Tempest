// Area: performance
import { describe, expect, it } from 'vitest';
import { addAction, felt, frames, MOST_ACTIONS, moveKind, slowest, tellsBattery, type Action, type Recording } from './recording';

const act = (over: Partial<Action> = {}): Action => ({ what: 'Tap: locate', layer: 'wind', at: 1, zoom: 10, tilt: 0, worstMs: 17, freezes: [], steps: [], downloads: 0, ...over });

describe('a recording of real use', () => {
  it('takes "full and charging" as a browser that will not say', () => {
    expect(tellsBattery({ level: 1, charging: true })).toBe(false);
    expect(tellsBattery({ level: 1, charging: false })).toBe(true);
    expect(tellsBattery({ level: 0.8, charging: true })).toBe(true);
  });
  it('counts a smooth action as not felt, and a map that never settled as felt', () => {
    expect(felt(act({ answerMs: 40, settledMs: 300 }))).toBe(0);
    expect(felt(act({ settledMs: null }))).toBeGreaterThan(0);
    expect(felt(act({ move: { seconds: 1, fps: 20, mapFps: 20 } }))).toBe(100);
  });

  it('puts the most felt first, and names the step that took the most', () => {
    const g = slowest([
      act(),
      act({ what: 'Pan the map', worstMs: 300, move: { seconds: 1, fps: 25, mapFps: 25 }, steps: [{ name: 'Frame: whole frame', ms: 400 }, { name: 'Cornices', ms: 90 }] }),
      act({ what: 'Pan the map', worstMs: 100, move: { seconds: 1, fps: 45, mapFps: 40 }, steps: [{ name: 'Cornices', ms: 20 }] }),
      act({ what: 'Pan the map', layer: 'clouds' }),
    ]);
    expect(g).toHaveLength(3);
    expect(g[0]).toMatchObject({ what: 'Pan the map', layer: 'wind', count: 2, worstMs: 300, fps: 45, mostly: { name: 'Cornices', ms: 110 } });
  });

  it('drops the smoothest when full, never the slow ones', () => {
    const r = { actions: [], leftOut: 0 } as unknown as Recording;
    addAction(r, act({ worstMs: 900 }));
    for (let i = 0; i < MOST_ACTIONS + 5; i++) addAction(r, act());
    expect(r.actions).toHaveLength(MOST_ACTIONS);
    expect(r.leftOut).toBe(6);
    expect(r.actions[0]!.worstMs).toBe(900);
  });

  it('tells the moves of the map apart', () => {
    expect(moveKind({ zoom: 0, tilt: 0, turn: 0 })).toBe('Pan the map');
    expect(moveKind({ zoom: -1, tilt: 0, turn: 8 })).toBe('Zoom out');
    expect(moveKind({ zoom: 0.5, tilt: 20, turn: 0 })).toBe('Tilt the map');
  });

  it('works out pictures a second', () => {
    expect(frames([20, 20, 60])).toEqual({ fps: 30, worstMs: 60 });
    expect(frames([])).toEqual({ fps: 0, worstMs: 0 });
  });
});
