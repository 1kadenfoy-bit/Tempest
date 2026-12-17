// "How it's calculated" for radar (Kaden, Dec 15 2026, Round 9), as the code
// does it (adapters/eccc-radar/radar.ts, app/radar/recolour.ts). Equations and
// symbols are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Frames',
    equations: [R`t_{n} = t_{0} + 6n\ \text{min}`],
    terms: [
      { symbol: 't_{0}', meaning: 'The oldest frame shown (3 hours back)' },
      { symbol: 'n', meaning: 'Frame number; ECCC adds a frame every 6 minutes' },
    ],
  },
  {
    title: 'At the pin',
    equations: [R`r_{n} = r\bigl(x_{\text{pin}},\,t_{n}\bigr)`],
    terms: [
      { symbol: 'r_{n}', meaning: 'ECCC’s own rain rate at the pin’s pixel in frame n (mm/h), as it reports it; one bar per frame' },
    ],
    note: 'Radar is observed, not forecast: the now line sits near the right of the chart, past frames to its left.',
  },
  {
    title: 'Colours',
    equations: [R`c = C_{\text{precip}}(r,\ \text{type})`],
    terms: [
      { symbol: R`C_{\text{precip}}`, meaning: 'Precipitation’s smooth rain, mixed and snow colours. Each colour of ECCC’s picture is matched to its rate and type and drawn again in them on the phone' },
    ],
  },
];

export const sources: readonly string[] = [
  'Radar composite, rain rate and type: Environment and Climate Change Canada, MSC GeoMet (RADAR_1KM_RRAI and Radar_1km_SfcPrecipType)',
  'Rate from echo: ECCC uses Marshall & Palmer 1948, Z = 200 R^1.6 for rain',
];
