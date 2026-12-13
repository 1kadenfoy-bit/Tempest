// Sun layer map fill: the UV index coloured on the device by the app's
// renderer through a lookup strip built from the published UV scale
// (core/sun/uv.ts). The renderer is the typed-rate one with a single kind:
// all three strips are the same and the second number is always 0.
import { lookupStrip, rampColor } from '../../core/color/ramp';
import { UV_MAX, UV_STOPS, uvPosition, uvRamp } from '../../core/sun/uv';
import type { GridField } from '../../core/vocabulary';

/** Low values let the map show through: 40% at UV 1, full from about 4. */
export const UV_ALPHA = { from: 0.4, full: 0.3 };
/** Overall strength of the fill, so the terrain reads through. */
export const UV_OPACITY = 0.7;

export function uvRenderStyle() {
  const row = lookupStrip(uvRamp(), 0, UV_MAX, 1024, UV_ALPHA);
  return { strips: [row, row, row] as [typeof row, typeof row, typeof row], max: UV_MAX, mixedFrom: 2, secondFrom: 3, opacity: UV_OPACITY };
}

/** Two numbers per cell for the GPU: the value, and 0 (one kind only). Missing cells are 0 (not drawn). */
export function uvDrawField(f: GridField, gridKey: string, clear = false) {
  const v = clear ? f.values.uv_index_clear_sky : f.values.uv_index;
  const data = new Float32Array(f.nx * f.ny * 2);
  if (v) for (let i = 0; i < f.nx * f.ny; i++) { const x = v[i]!; data[i * 2] = Number.isFinite(x) ? Math.max(0, x) : 0; }
  return { gridKey, bbox: f.bbox, nx: f.nx, ny: f.ny, data };
}

/** CSS gradient of the scale, each whole number where the legend places it. */
export function uvGradient(): string {
  return `linear-gradient(90deg, ${UV_STOPS.map((s) => `${s.color} ${(uvPosition(s.value) * 100).toFixed(1)}%`).join(', ')})`;
}

/** A value's colour for the chart (opaque). */
export function uvColor(v: number): string {
  const { valueStops, colors } = uvRamp();
  const [r, g, b] = rampColor({ valueStops, colors }, Math.max(UV_STOPS[0]!.value, v));
  return `rgb(${r},${g},${b})`;
}
