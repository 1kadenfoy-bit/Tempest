// "How it's calculated" for the Clouds layer, as the code does it
// (core/clouds/clouds.ts, core/clouds/volume.ts). Equations and symbols are
// LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'How much cloud at each height',
    equations: [R`C = 1 - \sqrt{\dfrac{100 - H}{100 - 70}}`, R`H = R\left(1 - i + i\,\dfrac{e_{w}}{e_{i}}\right)`],
    terms: [
      { symbol: 'C', meaning: 'Share of the sky covered at that height; none under 70 % humidity, all of it at 100 %' },
      { symbol: 'R', meaning: 'The model’s relative humidity at that height (19 levels, ground to about 12 km, and at 2 m where the model gives it)' },
      { symbol: 'i', meaning: '0 above −5 °C, 1 below −25 °C: cold cloud is ice, which forms in drier air' },
      { symbol: 'e_{w}, e_{i}', meaning: 'Humidity the air can hold over water and over ice' },
    ],
    note: 'A cloud is where C is 30 % or more. Its base and top are where C crosses 30 % between two levels, over the real ground.',
  },
  {
    title: 'How low cloud can reach',
    equations: [R`z_{0} = z_{g} + 125\,(\bar{T} - \bar{T}_{d})`],
    terms: [
      { symbol: 'z_{0}', meaning: 'The height where the lowest air condenses: no cloud is drawn under it, however damp the air' },
      { symbol: 'z_{g}', meaning: 'The model’s own ground, which is smoother than the real one' },
      { symbol: R`\bar{T}, \bar{T}_{d}`, meaning: 'Temperature and dew point of the lowest 300 m of air once stirred together, taken down to the ground' },
    ],
    note: 'Damp air near the ground is not yet cloud: it has to rise and cool first, about 125 m for each °C between its temperature and dew point. 5 °C with a dew point of 1 °C makes cloud from 500 m up. A mountain that stands above the model’s ground can reach into it.',
  },
  {
    title: 'Share of the sky covered',
    equations: [R`C_{\text{sky}} = 1 - \prod_{k}\,(1 - C_{k})`],
    terms: [{ symbol: 'C_{k}', meaning: 'The most each separate cloud covers; clouds apart in height overlap by chance' }],
    note: 'Low cloud is below 2,000 m, high cloud above 6,000 m. The pin is in cloud when its height is inside one that covers half the sky or more.',
  },
  {
    title: 'Kind of cloud',
    equations: [R`\Gamma = \dfrac{T_{\text{base}} - T_{\text{top}}}{z_{\text{top}} - z_{\text{base}}}`],
    terms: [{ symbol: R`\Gamma`, meaning: 'How fast the air cools through the cloud: 6.5 °C per km or more makes heaps, less makes sheets' }],
    note: 'The likely kind, from the height, thickness, cover and Γ. Models do not forecast kinds.',
  },
  {
    title: 'What the map draws',
    equations: [R`A = 1 - e^{-C\,s\,k}`],
    terms: [
      { symbol: 'A', meaning: 'How much a cloud hides' },
      { symbol: 's, k', meaning: 'Length of the look through it, and how thick that kind is' },
    ],
    note: 'Where, how high, how thick and how much cloud come from the forecast. The outline of each single cloud does not: no forecast knows it, so it is a pattern that fills the forecast’s share of each model cell.',
  },
  {
    title: 'How right it is',
    equations: [],
    terms: [],
    note: 'Checked on HRDPS against 727 airports from Nov 26 to Dec 25, 2026. Cloud within 1,500 m of the ground, or not: right 83 times in 100 on the newest runs, 80 a day ahead, 77 two days ahead. The base is typically 170 m off, more often too low. At 56 mountain and road cameras in BC it caught all 6 in cloud, and wrongly said cloud at 5 of the other 50. It cannot tell fog from low cloud on flat ground, and is weakest in valley fog and deserts. Tops, against weather balloons, are typically within 600 m.',
  },
];

export const sources: readonly string[] = [
  'Humidity, temperature and height by level: the picked model, through Open-Meteo',
  'Cloud from humidity: Sundqvist, Berge & Kristjánsson 1989, Monthly Weather Review 117',
  'Humidity over water and ice: WMO-No. 8, Guide to Instruments and Methods of Observation',
  'Where stirred air condenses: the mixed-layer lifting condensation level, with Espy’s 125 m for each °C',
  'Overlap of clouds: Geleyn & Hollingsworth 1979',
  'Kinds: WMO International Cloud Atlas (heights and forms)',
];
