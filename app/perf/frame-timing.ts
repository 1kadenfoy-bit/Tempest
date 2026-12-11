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
  style?: { _layers?: Record<string, { type: string; id: string; implementation?: Record<string, unknown> }> };
  addLayer: Fn;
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
  for (const l of Object.values(m.style?._layers ?? {})) if (l.type === 'custom') wrapCustom(l.id, l.implementation);
  // Layers added later (the 3D streaks and clouds when switched on).
  const add = m.addLayer.bind(map) as (layer: { id: string; type: string; render?: unknown }, before?: string) => unknown;
  m.addLayer = ((layer: { id: string; type: string } & Record<string, unknown>, before?: string) => {
    if (layer.type === 'custom') wrapCustom(layer.id, layer);
    return add(layer, before);
  }) as unknown as Fn;
  return { whole, drawing };
}
