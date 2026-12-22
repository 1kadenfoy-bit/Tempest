// The hours after the one shown, read while the map rests (Dec 22, 2026).
// Going through the hours was the slowest everyday action on a weak signal:
// each hour was downloaded when it was reached. Once the view has been still
// for a moment, the next hours are read one at a time into the same store the
// map reads from, so the slider finds them there.
//
// Only after a touch, so an app left open and untouched asks for nothing
// (e2e/requests.spec.ts), never with the screen off, and not when the phone
// asks apps to save data.

/** How many hours after the one shown. */
export const HOURS_AHEAD = 12;
/** How long the map rests first. */
const REST = 1500;
/** How often it looks whether the map is still loading. */
const LOOK = 250;
/** A map drawn again longer than this after the last touch was not drawn for the person. */
const TOUCHED_WITHIN = 60_000;

/** The next steps after `at`, soonest first. */
export function stepsAhead(steps: readonly Date[], at: Date, hours = HOURS_AHEAD): Date[] {
  const from = at.getTime(), to = from + hours * 3_600_000;
  return steps.filter((s) => s.getTime() > from && s.getTime() <= to);
}

let timer = 0;
let turn = 0;
let touched = performance.now();
for (const type of ['pointerdown', 'pointerup', 'keydown', 'wheel']) addEventListener(type, () => { touched = performance.now(); }, { capture: true, passive: true });

/** Something else is being drawn: read no further than the hour already on its way. */
export function stopReadingAhead(): void {
  clearTimeout(timer);
  turn += 1;
}

/**
 * Read these steps with `read`, one after another, once the map has rested. What
 * the person is waiting for goes first: nothing more is asked while `idle` says
 * no. A step that fails ends it.
 */
export function readAhead(steps: readonly Date[], read: (step: Date) => Promise<unknown>, idle: () => boolean = () => true): void {
  stopReadingAhead();
  const mine = turn;
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (!steps.length || saving || performance.now() - touched > TOUCHED_WITHIN) return;
  timer = window.setTimeout(() => void (async () => {
    for (const step of steps) {
      while (mine === turn && !document.hidden && !idle()) await new Promise((res) => setTimeout(res, LOOK));
      if (mine !== turn || document.hidden) return;
      try { await read(step); } catch { return; }
    }
  })(), REST);
}
