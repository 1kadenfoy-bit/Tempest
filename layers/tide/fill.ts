// The Tides layer's colours on the map, coloured on the device from numbers by
// the grid renderer (render/grid-gl/typed-rate-layer.ts), inside the water only.
import { lookupStrip } from '../../core/color/ramp';
import { FLOW, HEIGHT } from '../../core/tide/colours';

/** Opaque enough to read on blue water, with the shading of the shore still through it. */
const OPACITY = 0.92;
const LOW = HEIGHT.valueStops[0]![0], HIGH = HEIGHT.valueStops.at(-1)![0], FASTEST = FLOW.valueStops.at(-1)![0];

export function tideRenderStyle(shown: 'height' | 'flow') {
  const row = shown === 'height' ? lookupStrip(HEIGHT, LOW, HIGH, 1024) : lookupStrip(FLOW, 0, FASTEST, 1024);
  return { strips: [row, row, row] as [typeof row, typeof row, typeof row], max: shown === 'height' ? HIGH - LOW : FASTEST, mixedFrom: 2, secondFrom: 3, opacity: OPACITY, covered: true };
}

/** Two numbers a square for the GPU (rows south to north), from metres off the middle level or knots: the value on the strip times how much of the square is known, and that share. */
export function tideDrawField(f: { bbox: readonly [number, number, number, number]; nx: number; ny: number; values: Float32Array; cover?: Float32Array | undefined }, shown: 'height' | 'flow', gridKey: string) {
  const data = new Float32Array(f.nx * f.ny * 2), zero = shown === 'height' ? LOW : 0, top = shown === 'height' ? HIGH - LOW : FASTEST;
  for (let i = 0; i < f.nx * f.ny; i++) {
    const v = f.values[i]!, cover = f.cover ? f.cover[i]! : 1;
    if (!Number.isFinite(v) || !(cover > 0)) continue;
    data[i * 2] = Math.max(0, Math.min(top, v - zero)) * cover;
    data[i * 2 + 1] = cover;
  }
  return { gridKey: `${gridKey}|${shown}`, bbox: [...f.bbox] as [number, number, number, number], nx: f.nx, ny: f.ny, data };
}
