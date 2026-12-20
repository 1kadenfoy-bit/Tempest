// IREQ, the clothing a person needs in the cold (ISO 11079:2007, Annex A),
// ported from pythermalcomfort 4.9.1 (MIT licence), `ireq`, for the
// "neutral" criterion only: the clothing that keeps a person comfortable
// (skin 35.7 − 0.0285 M, skin wetness 0.001 M), not the bare minimum.
// Checked against pythermalcomfort on Dec 20, 2026 (core/temperature/feels/feels.test.ts).
//
// The standard covers air at 10 °C and colder, wind at the body 0.4 to 18 m/s,
// and work 58 to 400 W/m².

const SIGMA_EPS_AR = 5.67e-8 * 0.95 * 0.77;
const vapour = (t: number) => 0.1333 * Math.exp(18.6686 - 4030.183 / (t + 235));

export interface IreqInput {
  /** Air (°C). */
  t: number;
  /** Mean radiant temperature (°C). */
  tr: number;
  /** Air speed at the body (m/s). */
  v: number;
  /** Relative humidity (%). */
  rh: number;
  /** Metabolic rate (W/m²). */
  met: number;
  /** Walking speed (m/s). */
  walk: number;
  /** Clothing's air permeability (l/m²/s); 1 = wind-proof outer layer. */
  p: number;
}

function radiation(tcl: number, tr: number): number {
  const d = tcl - tr;
  if (Math.abs(d) < 1e-4) return SIGMA_EPS_AR * 4 * (273 + (tcl + tr) / 2) ** 3;
  return (SIGMA_EPS_AR * ((273 + tcl) ** 4 - (273 + tr) ** 4)) / d;
}

/**
 * The garment insulation (clo) a person needs to be comfortable: ISO 11079's
 * IREQ for the neutral criterion, turned into basic clothing insulation (Icl),
 * the number clothing tables list. Negative when the air is warm enough for none.
 */
export function cloNeeded(x: IreqInput): number {
  const { t, tr, v, rh, met, walk, p } = x;
  const ia = 0.092 * Math.exp(-0.15 * v - 0.22 * walk) - 0.0045;
  const corr = 0.54 * Math.exp(-0.15 * v - 0.22 * walk) * p ** 0.075 - 0.06 * Math.log(p) + 0.5;
  const tex = 29 + 0.2 * t;
  const pex = vapour(tex);
  const pa = (rh / 100) * vapour(t);
  const tsk = 35.7 - 0.0285 * met;
  const wet = 0.001 * met;
  const psk = vapour(tsk);
  let ireq = 0.5, step = 0.5, balance = 1, tcl = 0, r = 0, c = 0;
  for (let k = 0; k < 150 && Math.abs(balance) > 0.01; k++) {
    const fcl = 1 + 1.197 * ireq;
    const e = (wet * (psk - pa)) / ((0.06 / 0.38) * (ia + ireq));
    const res = 1.73e-2 * met * (pex - pa) + 1.4e-3 * met * (tex - t);
    tcl = tsk - ireq * (met - e - res);
    const hr = radiation(tcl, tr);
    const hc = 1 / ia - hr;
    r = fcl * hr * (tcl - tr);
    c = fcl * hc * (tcl - t);
    balance = met - e - res - r - c;
    if (balance > 0) { ireq -= step; step /= 2; } else ireq += step;
  }
  const final = (tsk - tcl) / (r + c);
  const fcl = 1 + 1.197 * final;
  return ((final + ia / fcl) / corr - 0.085 / fcl) / 0.155;
}
