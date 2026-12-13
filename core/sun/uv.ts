// The UV index: its colour scale and its category words. Pure.
//
// The scale is the published international one (WHO, "Global Solar UV Index:
// A Practical Guide", 2002), which Environment and Climate Change Canada uses
// too: Low 0–2 green, Moderate 3–5 yellow, High 6–7 orange, Very high 8–10
// red, Extreme 11+ violet, with one shade per whole number as commonly drawn.
// As with ECCC's PM2.5 scale for air quality, the colours are the source
// scale's own, placed at its whole numbers and blended between them
// (Tempest's scales are continuous, docs/06). Under 0.5 (night, or the sun
// barely up) nothing is drawn.
import type { Ramp } from '../color/ramp';

/** One colour per whole number from 1 to 11+. */
export const UV_STOPS: readonly { value: number; color: string }[] = [
  { value: 1, color: '#4EB400' },
  { value: 2, color: '#A0CE00' },
  { value: 3, color: '#F7E400' },
  { value: 4, color: '#F8B600' },
  { value: 5, color: '#F88700' },
  { value: 6, color: '#F85900' },
  { value: 7, color: '#E82C0E' },
  { value: 8, color: '#D8001D' },
  { value: 9, color: '#FF0099' },
  { value: 10, color: '#B54CFF' },
  { value: 11, color: '#998CFF' },
];

export const UV_CUTOFF = 0.5;
/** The scale's right end (the strip saturates here; Extreme is 11 and up). */
export const UV_MAX = 12;

export function uvRamp(): Ramp {
  const n = UV_STOPS.length;
  return {
    valueStops: UV_STOPS.map((s, i) => [s.value, i / (n - 1)] as [number, number]),
    colors: UV_STOPS.map((s) => s.color),
    cutoff: UV_CUTOFF,
  };
}

/** Where a value sits along the legend (0..1), by the same whole numbers the colours use. */
export function uvPosition(v: number): number {
  const s = UV_STOPS;
  if (v <= s[0]!.value) return 0;
  if (v >= s[s.length - 1]!.value) return 1;
  return (v - s[0]!.value) / (s[s.length - 1]!.value - s[0]!.value);
}

export interface UvCategory {
  /** "Moderate". */
  name: string;
  /** ECCC's advice for the category, shortened. */
  advice: string;
  /** The category's colour on the scale. */
  color: string;
}

/**
 * The category of a UV index, rounded to a whole number as ECCC reports it
 * (canada.ca, "UV index and sun safety"): Low 0–2, Moderate 3–5, High 6–7,
 * Very high 8–10, Extreme 11+.
 */
export function uvCategory(v: number): UvCategory {
  const r = Math.max(0, Math.round(v));
  if (r <= 2) return { name: 'Low', advice: 'Minimal sun protection needed, more on snow or water', color: UV_STOPS[0]!.color };
  if (r <= 5) return { name: 'Moderate', advice: 'Take precautions: hat, sunglasses, sunscreen', color: UV_STOPS[2]!.color };
  if (r <= 7) return { name: 'High', advice: 'Protection required: seek shade around midday', color: UV_STOPS[5]!.color };
  if (r <= 10) return { name: 'Very high', advice: 'Extra precautions: unprotected skin burns quickly', color: UV_STOPS[7]!.color };
  return { name: 'Extreme', advice: 'Full protection: unprotected skin burns in minutes', color: UV_STOPS[10]!.color };
}
