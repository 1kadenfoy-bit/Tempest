// "How it's calculated" for the Snow layer: what the app does, as the code
// does it (core/snow/ground-depth.ts, core/snow/terms.ts, core/snow/budget.ts).
// Equations and symbols are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Snow on the ground now',
    equations: [R`D(z) = D_m + \dfrac{\Delta D}{\Delta z}\,(z - z_m)`, R`D = (D(z) + 0.1)\,e^{\,\sum w_s \ln\frac{D_s + 0.1}{D_m(z_s) + 0.1} / (0.6 + \sum w_s)} - 0.1`],
    terms: [
      { symbol: 'D_m', meaning: 'Depth in the analysis for its square (m), at the square’s average height' },
      { symbol: 'z,\\ z_m', meaning: 'The real height, and the square’s average height (m)' },
      { symbol: R`\Delta D / \Delta z`, meaning: 'How depth changes with height in the squares within about 14 km' },
      { symbol: 'D_s,\\ w_s', meaning: 'Depth at each snow station nearby, and its weight: less with distance (60 km) and height difference (800 m)' },
    ],
    note: 'In Canada and the lower 48 states from the weather service’s snow analysis, elsewhere from the forecast’s own depth. Checked on Dec 25 2026 at 102 BC snow stations over 900 m, each left out in turn: half were within 11 cm.',
  },
  {
    title: 'Depth, hour by hour',
    equations: [R`D(t+1) = D(t) + N + W - S - R - M - E`],
    terms: [
      { symbol: 'N', meaning: 'New snow' }, { symbol: 'W', meaning: 'Wind, in or out' }, { symbol: 'S', meaning: 'Settling' },
      { symbol: 'R', meaning: 'Rain' }, { symbol: 'M', meaning: 'Sun and warmth' }, { symbol: 'E', meaning: 'Into the air' },
    ],
    note: 'It passes through the depth known now. Old snow and new snow are kept as two layers. Temperature, humidity and wind are read at the real height. Tried on 1,743 days at 68 BC snow stations, October to December 2026, with the temperature and precipitation they measured: half of the days came within 2 cm of the change measured, and half of the big snow days within 5 cm. It takes too little off on days of rain. How the wind moves snow is not checked.',
  },
  {
    title: 'New snow',
    equations: [R`N = \dfrac{P\,s}{\rho_n}`, R`\rho_n = 67.92 + 51.25\,e^{T/2.59}`],
    terms: [
      { symbol: 'P', meaning: 'Water the model gives (mm)' }, { symbol: 's', meaning: 'Share falling as snow, from the wet-bulb temperature' },
      { symbol: R`\rho_n`, meaning: 'How dense it lands (kg/m³)' }, { symbol: 'T', meaning: 'Air temperature (°C)' },
    ],
  },
  {
    title: 'Settling',
    equations: [R`S_{old} = 0.00067\,D_{old}`, R`S_{new} = D_{new}\left(0.01\,k\,e^{-0.046(\rho-150)} + \dfrac{3600\,g\,m\,k^2}{3.6\times10^{6}\,e^{0.021\rho}}\right)`],
    terms: [
      { symbol: 'k', meaning: 'Softness: 1 at 0 °C, less in the cold (e to the power 0.04 T)' },
      { symbol: R`\rho`, meaning: 'Density of the new snow (kg/m³); the first term keeps its full rate under 150' },
      { symbol: 'm', meaning: 'Half the new snow’s weight (kg/m²)' },
    ],
    note: 'Each hour. Twice as fast in melting snow, seven times in rain. Snow counts as new until it has settled to 200 kg/m³. The rate for old snow, 1.6% a day, and the one for rain are measured at BC’s snow stations.',
  },
  {
    title: 'Rain, sun and warmth',
    equations: [R`R = 0.0125\,P_r\,T`, R`M = 0.05\,T + 0.0094\,(1-\alpha)\,Q`],
    terms: [
      { symbol: 'P_r', meaning: 'Rain (mm)' }, { symbol: 'T', meaning: 'Air temperature above 0 °C' },
      { symbol: 'Q', meaning: 'Sunlight on the slope (W/m²), a third of it under trees' }, { symbol: R`\alpha`, meaning: 'Sunlight sent back: 0.85 for new snow down to 0.6 for old' },
    ],
    note: 'In mm of water, taken off the top at the density it has. Between 0 and 1 °C the melt builds up slowly.',
  },
  {
    title: 'Wind',
    equations: [R`u > 9.43 + 0.18\,T + 0.0033\,T^2`, R`W = \mp\dfrac{u^{3.8}}{233847}\cdot\dfrac{3600}{500}\cdot\dfrac{\text{slope}}{0.35}`],
    terms: [
      { symbol: 'u', meaning: 'Wind 10 m over the ground (m/s): it lifts snow only above the first line' },
      { symbol: R`\text{slope}`, meaning: 'How steeply the ground rises into the wind (snow leaves) or falls away from it (snow lands)' },
    ],
    note: 'Our own simple estimate of where it lands: only lately fallen snow moves, almost none among trees. Gullies and ridge crests smaller than the map’s squares are not in it.',
  },
  {
    title: 'Cornices',
    equations: [R`Q = \sum_{30\,d} \dfrac{u^{3.8}}{233847}\cdot 3600\,\cos\theta \;\ge\; 5000\ \text{kg/m}`],
    terms: [
      { symbol: 'u', meaning: 'Wind at the ridge (m/s), only while it lifts snow and at least 3 mm of water fell as snow in the 72 hours before' },
      { symbol: R`\theta`, meaning: 'How far the wind turns from blowing straight over the edge' },
    ],
    note: 'Shown where the ground falls 31° or steeper on one side of a ridge and not on the other, the snow is at least 60 cm deep, and the wind of the last 30 days carried this much snow over the edge. “Growing” is 1,000 kg/m in the last 24 hours. The ridges come from terrain 12 m a square. The limits are our own estimate and are not checked against real cornices. They are drawn at least four times life size.',
  },
  {
    title: 'Into the air',
    equations: [R`E = (0.18 + 0.098\,u)\,(e_s - e)`],
    terms: [{ symbol: 'e_s,\\ e', meaning: 'Vapour pressure at the snow and in the air (hPa); E in mm of water a day' }],
  },
];

export const sources = [
  'ECCC: CaLDAS-NSRPS snow depth analysis; in the lower 48 states SNODAS (US National Weather Service), once a day; snow stations of BC, Alberta and the networks in Credits',
  'Hedstrom and Pomeroy 1998: density of new snow',
  'Anderson 1976, as used in SNTHERM: settling of new snow',
  'BC Automated Snow Weather Stations: settling of old and rained-on snow',
  'Sturm and others 2010: density of snow on the ground',
  'Pellicciotti and others 2005: melt by temperature and sunlight',
  'Li and Pomeroy 1997: the wind that starts to move snow',
  'Tabler: how much snow the wind carries',
  'Vogel and others 2012, Hancock and others 2020: cornices grow in storms with wind across the ridge (Svalbard)',
  'Mapterhorn: terrain heights',
  'Kuz’min 1961: snow into the air',
] as const;
