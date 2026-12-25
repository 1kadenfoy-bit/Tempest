// The Snow layer's colours on the map: how deep the snow lies, or what one
// bar's hours change it by, coloured on the device from numbers by the
// grid renderer (render/grid-gl/typed-rate-layer.ts), which fades the picture
// along a smooth line where the snow ends. Snow that did not change keeps its
// own pale colour.
import { lookupStrip, rampColor, type AlphaRamp, type Ramp } from '../../core/color/ramp';
import { DEPTH, GAIN, LOSS, STILL, type Steps } from '../../core/snow/colours';

/** Thin snow lets the map show through. */
const DEPTH_ALPHA: AlphaRamp = { from: 0.45, full: 0.3 };
/** So terrain shading reads through at any value. */
const OPACITY = 0.78;
/** Less snow than this (cm) is not coloured. */
export const BARE = 1;
/** Depths are placed on the strip by their square root, so shallow snow keeps its steps. */
const place = Math.sqrt;

const ramp = (steps: Steps, at: (v: number) => number = (v) => v): Ramp => ({
  valueStops: steps.map(([v], i) => [at(v), i / (steps.length - 1)] as [number, number]),
  colors: steps.map(([, c]) => c),
});
const withStill = (steps: Steps): Steps => [[0, STILL], ...steps];
const depthRamp = ramp(DEPTH), gainRamp = ramp(withStill(GAIN)), lossRamp = ramp(withStill(LOSS));
const DEEPEST = DEPTH.at(-1)![0], MOST_CHANGE = Math.max(GAIN.at(-1)![0], LOSS.at(-1)![0]);

/** Snow this deep (cm) covers its square wholly; the edge of the snow runs through shallower ones. */
const COVERS = 2 * BARE;

export function snowRenderStyle(shown: 'depth' | 'change') {
  const row = shown === 'depth'
    ? lookupStrip(ramp(DEPTH, place), 0, place(DEEPEST), 1024, DEPTH_ALPHA)
    // From the most lost at the left end to the most gained at the right.
    : Array.from({ length: 1024 }, (_, i) => { const c = (i / 1023) * 2 * MOST_CHANGE - MOST_CHANGE; return rampColor(c >= 0 ? gainRamp : lossRamp, Math.abs(c)); });
  return { strips: [row, row, row] as [typeof row, typeof row, typeof row], max: shown === 'depth' ? place(DEEPEST) : 2 * MOST_CHANGE, mixedFrom: 2, secondFrom: 3, opacity: OPACITY, covered: true };
}

/** Two numbers per square for the GPU, from depths and changes in cm (rows south to north): the value on the strip times the cover, and the cover, 0 where there is no snow. */
export function snowDrawField(f: { bbox: readonly [number, number, number, number]; nx: number; ny: number; depth: Float32Array; change: Float32Array }, shown: 'depth' | 'change', gridKey: string) {
  const data = new Float32Array(f.nx * f.ny * 2);
  for (let i = 0; i < f.nx * f.ny; i++) {
    const d = f.depth[i]!, c = f.change[i]!;
    if (shown === 'change' && !Number.isFinite(c)) continue;
    // Snow that melted away in these hours still has its loss to show.
    const lies = Math.max(Number.isFinite(d) ? d : 0, shown === 'change' ? Math.abs(c) : 0), cover = Math.min(1, lies / COVERS);
    data[i * 2] = (shown === 'depth' ? place(lies) : Math.max(0, Math.min(2 * MOST_CHANGE, c + MOST_CHANGE))) * cover;
    data[i * 2 + 1] = cover;
  }
  return { gridKey: `${gridKey}|${shown}`, bbox: [...f.bbox] as [number, number, number, number], nx: f.nx, ny: f.ny, data };
}

const rgb = ([r, g, b]: readonly number[]) => `rgb(${r},${g},${b})`;
/** A depth's colour on the scale (cm); undefined for bare ground. */
export const depthColour = (cm: number): string | undefined => (cm >= BARE ? rgb(rampColor(depthRamp, cm)) : undefined);
/** A change's colour on the scale (cm); snow that did not change has its own. */
export const changeColour = (cm: number): string => rgb(rampColor(cm >= 0 ? gainRamp : lossRamp, Math.abs(cm)));

/** The scale as an even bar of its colours. */
const even = (colors: readonly string[]) => `linear-gradient(90deg, ${colors.join(', ')})`;
export const depthGradient = (): string => even(DEPTH.map(([, c]) => c));
export const changeGradient = (): string => even([...[...LOSS].reverse().map(([, c]) => c), STILL, ...GAIN.map(([, c]) => c)]);
/** The values the legends name, each at its place along the bar, 0 to 1. */
export const depthTicks = (): { at: number; cm: number }[] => DEPTH.map(([cm], i) => ({ at: i / (DEPTH.length - 1), cm })).filter((_, i) => i % 2 === 1 || i === 0);
export const changeTicks = (): { at: number; cm: number }[] => {
  const all = [...[...LOSS].reverse().map(([v]) => -v), 0, ...GAIN.map(([v]) => v)];
  return all.map((cm, i) => ({ at: i / (all.length - 1), cm })).filter((t) => [-15, -3, 0, 5, 20, 50].includes(t.cm));
};
