// Asks for an animation's next picture no sooner than it is needed (Kaden's
// item 18, battery, Dec 31 2026). An effect on the map moves by redrawing the
// whole map, so every picture it asks for costs the phone a full frame. Asking
// again at once gives the screen's own rate: on a phone with a 120 Hz screen,
// twice the work of 60 for a movement of half a pixel.
//
// The wait is counted from the start of the frame being drawn, not from the
// moment of asking, so a slow frame does not make the animation slower still.
// The time asked for lies a little before the screen's refresh that is meant:
// the picture itself is drawn on that refresh.

/** For things that glide: 60 a second on screens of 60 and 120 Hz, never slower than the screen's own rate below that. */
export const SMOOTH_MS = 10;
/** For slow things, such as waves: about 30 a second. */
export const SLOW_MS = 30;

/** How long to wait from `now`, in a frame that began at `began`: never longer than `ms`, whatever the clocks say. */
export const waitFor = (ms: number, now: number, began: number): number => Math.min(ms, Math.max(0, ms - (now - began)));

/** Whether everything that moves stands still for now, what is held back until it moves again, and the time lost to standing still. */
let still = false;
const held = new Set<() => void>();
let since = 0, lost = 0;

/** Stops every animation on the map, or lets them go on from where they stood. */
export function restMotion(on: boolean): void {
  if (on === still) return;
  still = on;
  if (on) { since = performance.now(); return; }
  lost += performance.now() - since;
  const asks = [...held];
  held.clear();
  for (const ask of asks) ask();
}
export const motionRests = (): boolean => still;
/** Seconds of movement so far: stands while the animations rest, so nothing jumps when they go on. */
export const motionSeconds = (): number => ((still ? since : performance.now()) - lost) / 1000;

/**
 * A clock for things that move only while the map does, and a moment after
 * (the waves every layer shows; Kaden's item 25, Dec 31 2026). While the map
 * moves it is redrawn anyway, so the movement costs nothing; then it slows to a
 * stop, and the map rests as it would without it.
 */
export class RestingClock {
  private seconds = 0;
  private last = 0;
  private until = 0;

  /** `after`: how long it goes on once woken (ms); it slows down over the last `ease`. */
  constructor(private readonly after = 3500, private readonly ease = 1500) {}

  /** The map moved, or there is something new to see. */
  wake(now = performance.now()): void { this.until = now + this.after; }
  /** Called for every picture: the time to draw, in seconds, and whether another picture is wanted. */
  tick(now = performance.now()): { seconds: number; moves: boolean } {
    // A gap between two pictures is time stood still, not time to catch up on.
    const pace = still ? 0 : Math.min(1, Math.max(0, (this.until - now) / this.ease));
    this.seconds += (Math.min(100, Math.max(0, now - this.last)) / 1000) * pace;
    this.last = now;
    return { seconds: this.seconds, moves: pace > 0 };
  }
}

export class FrameTimer {
  private timer = 0;

  constructor(private readonly ask: () => void) {}

  /** Call while drawing a picture: asks for the next one `ms` after this frame began. A picture drawn sooner, as when the map moves, puts it off. */
  next(ms: number): void {
    if (still) { clearTimeout(this.timer); held.add(this.ask); return; }
    const now = performance.now(), began = Number(document.timeline.currentTime ?? now);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(this.ask, waitFor(ms, now, began));
  }

  stop(): void { clearTimeout(this.timer); held.delete(this.ask); }
}
