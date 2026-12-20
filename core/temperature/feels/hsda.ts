// HSDA, the US Army's Heat Strain Decision Aid (USARIEM; Givoni and Goldman
// family). Equations from Potter et al. 2017 (J Therm Biol 64:78–85, Table 1)
// and USARIEM report T21-05 (SSRN 4881743, Appendix A).
//
// The Army accepts air 10 to 50 °C, wind at the person 0.45 to 9 m/s, any
// humidity, radiant temperature up to 40 °C above the air and clothing 0.6 to
// 4 clo. The app uses the equilibrium core temperature (where the body would
// level off) and the sweat rate. With skin at 36.5 °C this reproduces the 14
// worked cases in T21-05 Table 5 (checked Dec 20, 2026, in the research code).

/** One clothing set (T21-05 Appendix B): insulation and vapour permeability at 1 m/s, and how each changes with wind. */
export interface HsdaClothing { clo: number; cloVg: number; imClo: number; imCloVg: number }

/** PT-1, shorts and a t-shirt. */
export const SHORTS_AND_TSHIRT: HsdaClothing = { clo: 0.646, cloVg: -0.334, imClo: 0.742, imCloVg: 0.354 };

export const HSDA_WIND: readonly [number, number] = [0.45, 9];
export const HSDA_AIR: readonly [number, number] = [10, 50];
/** Body surface (m²): an average adult, 1.8 m². */
const AD = 1.8;
const TSK = 36.5;

const torr = (t: number) => 10 ** (8.1076 - 1750.286 / (t + 235));

export interface HsdaInput {
  /** Air (°C). */
  t: number;
  /** Relative humidity (%). */
  rh: number;
  /** Wind at the person (m/s); held to 0.45 to 9. */
  v: number;
  /** Mean radiant temperature (°C). */
  tr: number;
  /** Work (W/m²). */
  met: number;
  clothing?: HsdaClothing;
}

/** Where the core temperature levels off (°C), and sweat (litres an hour). */
export function hsda(x: HsdaInput): { core: number; sweat: number } {
  const c = x.clothing ?? SHORTS_AND_TSHIRT;
  const M = x.met * AD;
  const v = Math.min(HSDA_WIND[1], Math.max(HSDA_WIND[0], x.v));
  const veff = v + 0.004 * (M - 105);
  const pa = torr(x.t) * (x.rh / 100);
  const itEff = c.clo * veff ** c.cloVg;
  const cevap = c.imClo * veff ** c.imCloVg;
  const hrc = (6.45 * AD * (x.t - TSK)) / itEff;
  const u = (0.41 / c.clo) * veff ** -(0.43 + c.cloVg);
  const dr = x.tr - x.t;
  const rload = (-0.071 * dr * dr + 10.432 * dr) * (AD / 1.8);
  const ereq = hrc + M + u * rload;
  const emax = 14.21 * AD * cevap * (torr(TSK) - pa);
  const tcf = 36.75 + 0.004 * M + 0.0025 * u * rload + 0.0011 * hrc + 0.8 * Math.exp(0.0047 * (ereq - emax));
  // Fully used to the heat (12 days in it), as the Army's default.
  const aeff = (0.5 + 1.2 * (1 - Math.exp((37.15 - tcf) / 2))) * (1 - Math.exp(-0.005 * emax)) * Math.exp(-0.3 * 12);
  // Sweat (g/h): Shapiro et al. 1995. The newer piecewise form goes below zero for light clothes.
  const sweat = ereq > 0 && emax > 0 ? 27.9 * ereq * (emax / AD) ** -0.455 : 0;
  return { core: tcf + aeff, sweat: sweat / 1000 };
}
