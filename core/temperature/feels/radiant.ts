// Mean radiant temperature at the pin: how much the sun warms a person and how
// much a clear night sky cools them, from the model's sunshine on flat ground
// and its cloud cover. Open ground, no shade, no walls.
//
// - Sunshine split into direct and diffuse: Erbs, Klein and Duffie (1982).
// - Direct sun on a standing person: projection factor 0.308 cos(h (0.998 − h²/50000)),
//   VDI 3787 Part 2 (2008), as RayMan uses.
// - Longwave from the sky: Prata (1996) clear-sky emissivity, filled in by cloud as
//   Crawford and Duchon (1999); from the ground: the ground at air temperature.
// - Half the person sees the sky, half the ground; 70% of sunlight absorbed;
//   ground reflects 20% (grass and rock; snow reflects more, not yet used).
//   Weights as in VDI 3787 for a person in the open.

const SIGMA = 5.67e-8;
const SOLAR = 1361;
const ABSORB = 0.7;
const EMIT = 0.97;
const ALBEDO = 0.2;
const rad = Math.PI / 180;

export interface SkyInput {
  /** Air (°C). */
  t: number;
  /** Relative humidity (%). */
  rh: number;
  /** Sunshine on flat ground, direct and diffuse together (W/m²). */
  shortwave: number;
  /** Cloud cover, 0 to 1. */
  cloud: number;
  /** The sun's height above the horizon (degrees). */
  sunElevation: number;
}

/** Share of sunshine that comes from the whole sky rather than the sun's disc (Erbs et al. 1982). */
export function diffuseShare(kt: number): number {
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

/** Longwave from the sky (W/m²). */
export function skyLongwave(t: number, rh: number, cloud: number): number {
  const tk = t + 273.15;
  const e = (rh / 100) * 6.112 * Math.exp((17.67 * t) / (t + 243.5));
  const w = (46.5 * e) / tk;
  const clear = 1 - (1 + w) * Math.exp(-Math.sqrt(1.2 + 3 * w));
  const c = Math.min(1, Math.max(0, cloud));
  return (clear + (1 - clear) * c) * SIGMA * tk ** 4;
}

/** Mean radiant temperature (°C). */
export function meanRadiant(x: SkyInput): number {
  const tk = x.t + 273.15;
  const h = x.sunElevation;
  const ghi = h > 0 ? Math.max(0, x.shortwave) : 0;
  let diffuse = ghi, normal = 0;
  if (ghi > 0 && h >= 2) {
    const sinh = Math.sin(h * rad);
    const kt = Math.min(1, ghi / (SOLAR * sinh));
    diffuse = ghi * diffuseShare(kt);
    normal = (ghi - diffuse) / sinh;
  }
  const fp = 0.308 * Math.cos(h * (0.998 - (h * h) / 50000) * rad);
  const short = ABSORB * (0.5 * diffuse + 0.5 * ALBEDO * ghi + fp * normal);
  const long = EMIT * (0.5 * skyLongwave(x.t, x.rh, x.cloud) + 0.5 * EMIT * SIGMA * tk ** 4);
  return ((short + long) / (EMIT * SIGMA)) ** 0.25 - 273.15;
}
