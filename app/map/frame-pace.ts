// Where the processor draws the map for want of a graphics chip, a new frame
// starts only when the drawing is not far behind (Performance fix 1, Dec 11).
//
// Before Dec 11 the glow copied every finished frame back to the processor,
// which made the page wait for the graphics chip each frame: slow on the
// phone, but nothing could pile up. With the glow drawn on the chip, nothing
// waits. On GitHub's test machines, which draw in software, the page then
// handed over frames (up to 42 a second) faster than they were drawn; the
// next thing that had to wait for the drawing (the time chart's picture, a
// reload) waited for the whole queue, and tests ran out of time.
//
// So there each frame leaves a marker, set when it has been drawn (a WebGL
// fence, read without waiting). A new frame asked for while IN_FLIGHT are still
// being drawn starts as soon as one is done. A frame held back while the app is
// hidden waits until it is shown again (the app does no drawing while hidden).
//
// Only where the processor does the drawing (bloom.ts). With a graphics chip the
// browser itself keeps the page from running ahead, and in Safari leaving the
// marker is not free: the page stands still until the browser's graphics process
// has caught up. Measured on an Apple M1, Dec 24 2026: 2 ms of a usual frame of
// 8 ms, and up to 50 ms a frame while new ground came in.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { stopwatch } from '../../core/perf/stopwatch';

/** Frames the chip may still be drawing when the map starts another. */
export const IN_FLIGHT = 2;

export function paceFrames(map: MapLibreMap, g: WebGL2RenderingContext): void {
  const fences: WebGLSync[] = [];
  const drawn = (f: WebGLSync) => g.getSyncParameter(f, g.SYNC_STATUS) === g.SIGNALED;
  /** Forgets the frames the chip has drawn; true while too many are still being drawn. */
  // Timed for ?perf: asking whether a marker is set may make the page wait for the browser's graphics process (Safari).
  const behind = () => {
    const t0 = stopwatch.start();
    while (fences.length && drawn(fences[0]!)) g.deleteSync(fences.shift()!);
    stopwatch.stop('Frame: pace check', t0);
    return fences.length >= IN_FLIGHT;
  };
  map.on('render', () => {
    const f = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (f) fences.push(f);
    // Sent on now, so the marker is set even when no other drawing follows.
    g.flush();
  });
  const repaint = map.triggerRepaint.bind(map);
  let waiting = 0;
  let heldWhileHidden = false;
  const later = () => {
    waiting = 0;
    if (document.hidden) { heldWhileHidden = true; return; }
    if (behind()) waiting = window.setTimeout(later, 4);
    else repaint();
  };
  map.triggerRepaint = () => {
    if (waiting) return;
    if (behind()) waiting = window.setTimeout(later, 4);
    else repaint();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !heldWhileHidden) return;
    heldWhileHidden = false;
    map.triggerRepaint();
  });
}
