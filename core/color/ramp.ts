// Continuous colour ramps from design/tokens.json turned into lookup strips:
// evenly spaced RGBA entries between min and max, which the renderer indexes
// by value on the device. Lightness carries the order; values above the top
// stop saturate; values under the cutoff are transparent.

export type RGBA = [number, number, number, number];

export interface Ramp {
  /** [value, position 0..1 along the colours] pairs, ascending. */
  valueStops: [number, number][];
  /** Hex colours spaced evenly from position 0 to 1. */
  colors: string[];
  /** Values below this are not drawn. */
  cutoff?: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Position 0..1 along the colours for a value, by the ramp's value stops. */
export function rampPosition(ramp: Ramp, value: number): number {
  const stops = ramp.valueStops;
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return 0;
  if (value <= first[0]) return first[1];
  if (value >= last[0]) return last[1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, p1] = stops[i]!;
    const [v0, p0] = stops[i - 1]!;
    if (value <= v1) return p0 + ((value - v0) / (v1 - v0)) * (p1 - p0);
  }
  return last[1];
}

/**
 * Opacity along the ramp, so light amounts let the map show through and heavy
 * ones stand out: `from` at the bottom of the ramp to 1 at `full` (position).
 */
export interface AlphaRamp { from: number; full: number }

export function rampAlpha(ramp: Ramp, value: number, alpha?: AlphaRamp): number {
  if (!alpha) return 1;
  const pos = rampPosition(ramp, value);
  return Math.min(1, alpha.from + (1 - alpha.from) * Math.min(1, pos / alpha.full));
}

export function rampColor(ramp: Ramp, value: number, alpha?: AlphaRamp): RGBA {
  if (ramp.cutoff !== undefined && value < ramp.cutoff) return [0, 0, 0, 0];
  const pos = rampPosition(ramp, value) * (ramp.colors.length - 1);
  const i = Math.min(Math.floor(pos), ramp.colors.length - 2);
  const t = pos - i;
  const a = hexToRgb(ramp.colors[i]!);
  const b = hexToRgb(ramp.colors[i + 1]!);
  return [0, 1, 2].map((k) => Math.round(a[k]! + (b[k]! - a[k]!) * t)).concat(rampAlpha(ramp, value, alpha)) as RGBA;
}

/** `size` entries for values evenly spaced from min to max. */
export function lookupStrip(ramp: Ramp, min: number, max: number, size = 256, alpha?: AlphaRamp): RGBA[] {
  return Array.from({ length: size }, (_, i) => rampColor(ramp, min + ((max - min) * i) / (size - 1), alpha));
}

/** A continuous ramp as design/tokens.json gives it: [value, position on the legend bar] stops, one colour each. */
export interface TokenRamp { valueStops: number[][]; dark: string[] }

/** Each token value paired with its own colour, so a value on a stop lands exactly on that colour. */
export function tokenRamp(t: TokenRamp): Ramp {
  const n = t.dark.length;
  return { valueStops: (t.valueStops as [number, number][]).map(([v], i) => [v, i / (n - 1)] as [number, number]), colors: t.dark };
}

/** CSS gradient of a token ramp, each colour where the legend bar places its value: for the legend and the layer menu. */
export function tokenGradient(t: TokenRamp): string {
  const stops = (t.valueStops as [number, number][]).map(([, pos], i) => `${t.dark[i]} ${(pos * 100).toFixed(1)}%`);
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/**
 * A stepped ramp (precipitation's classic radar colours, Dec 15 2026): each
 * colour holds from its value up to the next value, with a hard edge between.
 * Built as a continuous ramp with each colour twice, so the same lookup strips
 * draw it.
 */
export function steppedRamp(values: readonly number[], colors: readonly string[], cutoff?: number): Ramp {
  const n = colors.length;
  const last = 2 * n - 1;
  const stops: [number, number][] = [];
  const doubled: string[] = [];
  colors.forEach((c, k) => {
    doubled.push(c, c);
    const from = values[k]!;
    const to = values[k + 1];
    stops.push([from, (2 * k) / last]);
    // The colour holds to just under the next value; the last one holds to the top.
    stops.push([to === undefined ? from + 1e-6 : to - 1e-6, (2 * k + 1) / last]);
  });
  return { valueStops: stops, colors: doubled, ...(cutoff !== undefined ? { cutoff } : {}) };
}

/** CSS gradient with hard edges, each colour an equal share: a stepped ramp's legend. */
export function stepGradient(colors: readonly string[], angle = '90deg'): string {
  const n = colors.length;
  return `linear-gradient(${angle}, ${colors.map((c, k) => `${c} ${((k / n) * 100).toFixed(1)}%, ${c} ${(((k + 1) / n) * 100).toFixed(1)}%`).join(', ')})`;
}
