// The Waves layer's colours on the map, coloured on the device from numbers by
// the grid renderer (render/grid-gl/typed-rate-layer.ts), inside the water only.
import { lookupStrip } from '../../core/color/ramp';
import { WAVES } from '../../core/waves/colours';

/** Opaque enough to read on blue water, with the shading of the shore still through it. */
const OPACITY = 0.9;
const TOP = WAVES.valueStops.at(-1)![0];

export function wavesRenderStyle() {
  const row = lookupStrip(WAVES, 0, TOP, 1024);
  return { strips: [row, row, row] as [typeof row, typeof row, typeof row], max: TOP, mixedFrom: 2, secondFrom: 3, opacity: OPACITY, covered: true };
}

/** Two numbers a square for the GPU (rows south to north): the height times how much of the square is known, and that share. */
export function wavesDrawField(f: { bbox: readonly [number, number, number, number]; nx: number; ny: number; h: Float32Array }, gridKey: string) {
  const data = new Float32Array(f.nx * f.ny * 2);
  for (let i = 0; i < f.nx * f.ny; i++) {
    const v = f.h[i]!;
    if (!Number.isFinite(v)) continue;
    data[i * 2] = Math.min(TOP, Math.max(0, v));
    data[i * 2 + 1] = 1;
  }
  return { gridKey, bbox: [...f.bbox] as [number, number, number, number], nx: f.nx, ny: f.ny, data };
}
