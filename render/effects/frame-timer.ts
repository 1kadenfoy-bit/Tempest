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
