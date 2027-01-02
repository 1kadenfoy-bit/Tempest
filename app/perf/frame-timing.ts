// What each frame of the map costs the main processor, for the ?perf speed
// test: the whole frame, MapLibre's drawing inside it, and each of the app's
// own drawing layers (the weather fills, the 3D streaks and clouds) inside
// that. Installed by the speed test only, around the map's own frame calls, so
// the map is unchanged for everyone else.
//
// What this cannot see: the graphics chip's own time. The phone's browser
// does not report it. It shows here only where the main processor has to wait
// for the chip (until Dec 11, the glow's copy of each frame; "Frame: glow" now).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { capFrames } from '../map/frame-cap';
import { stopwatch } from '../../core/perf/stopwatch';

type Fn = (...args: never[]) => unknown;
const WRAPPED = Symbol('perf-wrapped');

/** Replaces `obj[key]` with the same function timed under `name`. Once per function. */
function wrap(obj: Record<string, unknown>, key: string, name: string): boolean {
  const fn = obj[key] as (Fn & { [WRAPPED]?: true }) | undefined;
  if (typeof fn !== 'function' || fn[WRAPPED]) return false;
  const timed = function (this: unknown, ...args: never[]) {
    const t0 = stopwatch.start();
    try { return fn.apply(this, args); } finally { stopwatch.stop(name, t0); }
  } as Fn & { [WRAPPED]?: true };
  timed[WRAPPED] = true;
  obj[key] = timed;
  return true;
}

/** A plain name for one of the app's drawing layers, from its map layer id. */
function layerName(id: string): string {
  const names: Record<string, string> = {
    'precip-grid': 'precipitation',
    'temperature-grid': 'temperature',
    'wind-grid': 'wind',
    'temperature-ground': 'temperature, zoomed out',
    'wind-ground': 'wind, zoomed out',
    'air-grid': 'air quality',
    'wind-particles': '3D wind streaks',
    'clouds': '3D clouds',
  };
  return names[id] ?? id;
}

type Internals = {
  _render?: Fn;
  painter?: { render?: Fn };
  style?: { _layers?: Record<string, { type: string; id: string; implementation?: Record<string, unknown> }> } & Record<string, unknown>;
  _renderTaskQueue?: Record<string, unknown>;
  _camera?: Record<string, unknown>;
  terrain?: { tileManager?: Record<string, unknown> } | null;
  addLayer: Fn;
  on: (type: string, fn: () => void) => void;
};

/** Times one custom layer's drawing calls. */
function wrapCustom(id: string, impl: Record<string, unknown> | undefined): void {
  if (!impl) return;
  wrap(impl, 'render', `Frame: draw ${layerName(id)}`);
  wrap(impl, 'prerender', `Frame: prepare ${layerName(id)}`);
}

/**
 * Starts timing the map's frames. MapLibre's frame function (`_render`) and
 * its painter are internal: if a later MapLibre renames them, the frame
 * timings are missing from the results (and the card says so) but nothing
 * breaks.
 */
export function timeFrames(map: MapLibreMap): { whole: boolean; drawing: boolean } {
  const m = map as unknown as Internals & Record<string, unknown>;
  const whole = wrap(m, '_render', 'Frame: whole frame');
  const drawing = !!m.painter && wrap(m.painter as Record<string, unknown>, 'render', 'Frame: MapLibre drawing');
  // The parts of MapLibre's frame before it draws (task 15, Dec 11: on the globe, frames of about
  // 82 ms with almost none of it in the drawing). Each is internal: a later MapLibre that renames
  // one just leaves it out of the results.
  if (m._renderTaskQueue) wrap(m._renderTaskQueue, 'run', 'Frame: queued work (camera, gestures)');
  if (m.style) {
    wrap(m.style, 'update', 'Frame: style update');
    wrap(m.style, '_updateSources', 'Frame: which map pieces cover the view');
    wrap(m.style, '_updatePlacement', 'Frame: label placement');
    // Each source's own share of that (sources added later too).
    const each = () => {
      const tms = (m.style as { tileManagers?: Record<string, Record<string, unknown>> }).tileManagers ?? {};
      for (const [id, tm] of Object.entries(tms)) wrap(tm, 'update', `Frame: map pieces for ${id}`);
    };
    each();
    m.on('sourcedata', each);
  }
  if (m._camera) {
    wrap(m._camera, 'prepareNextFrame', 'Frame: camera');
    wrap(m._camera, 'clampCenterToGround', 'Frame: camera on the ground');
  }
  // 3D terrain's own map pieces: its tile manager exists once 3D is on.
  const terrain = () => { const tm = m.terrain?.tileManager; if (tm) wrap(tm, 'update', 'Frame: terrain pieces for 3D'); };
  terrain();
  m.on('terrain', terrain);
  for (const l of Object.values(m.style?._layers ?? {})) if (l.type === 'custom') wrapCustom(l.id, l.implementation);
  // Layers added later (the 3D streaks and clouds when switched on).
  const add = m.addLayer.bind(map) as (layer: { id: string; type: string; render?: unknown }, before?: string) => unknown;
  m.addLayer = ((layer: { id: string; type: string } & Record<string, unknown>, before?: string) => {
    if (layer.type === 'custom') wrapCustom(layer.id, layer);
    return add(layer, before);
  }) as unknown as Fn;
  // Around the timing, so a refresh the limit lets go is not timed as a picture.
  capFrames(map);
  return { whole, drawing };
}
