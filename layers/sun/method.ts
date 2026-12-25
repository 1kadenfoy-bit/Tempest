// "How it's calculated" for the Sun layer (Kaden, Dec 15 2026, Round 9), as the
// code does it (core/sun/correction.ts, core/sun/astro.ts). Equations and
// symbols are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Corrected UV',
    equations: [R`U = U_{\text{GFS}}\,f_{z}\,f_{\text{snow}}`, R`f_{z} = 1 + 0.10\,\dfrac{z - z_{m}}{1000}`, R`f_{\text{snow}} = 1 + 0.25\,s`],
    terms: [
      { symbol: R`U_{\text{GFS}}`, meaning: 'GFS’s UV index for the hour' },
      { symbol: 'z, z_{m}', meaning: 'The real ground height and the model’s smoothed ground there; f_z is kept between 0.8 and 1.4' },
      { symbol: 's', meaning: 'Share of the land within about 10 km above the local snow line (snow at least 5 cm deep)' },
    ],
    note: 'The card shows the sum as model + height + snow. Choosing “Model” in the layer settings shows the GFS value alone.',
  },
  {
    title: 'Sun and moon',
    equations: [R`\sin h = \sin\varphi\,\sin\delta + \cos\varphi\,\cos\delta\,\cos H`],
    terms: [
      { symbol: 'h', meaning: 'Height above the horizon' },
      { symbol: R`\varphi`, meaning: 'Latitude' },
      { symbol: R`\delta, H`, meaning: 'Declination and hour angle of the sun or moon' },
    ],
    note: 'Worked out on the phone. Sunrise and sunset are when the sun’s top edge crosses the horizon.',
  },
  {
    title: 'Sun or shade',
    equations: [R`\text{shade}:\; h_{\text{sun}} < h_{\text{skyline}}`],
    terms: [
      { symbol: R`h_{\text{sun}}`, meaning: 'The sun’s height above the horizon, every 5 minutes of the day' },
      { symbol: R`h_{\text{skyline}}`, meaning: 'How high the mountains (out to 40 km) and the buildings close by stand in the sun’s direction, seen from the pin' },
    ],
    note: 'Over the skyline it is sun, or partial shade when the pin stands in forest. The totals are rounded to half hours, and clouds are not counted.',
  },
  {
    title: 'Along the route',
    equations: [R`U_{n} = U_{\text{GFS}}(t_{n})\,f_{z}(z_{n})\,f_{\text{snow}}`],
    terms: [
      { symbol: 'U_{n}', meaning: 'The UV at each point when you are there, corrected for its own height; each 500 m bar shows the highest' },
    ],
  },
];

export const sources: readonly string[] = [
  'UV index: NOAA GFS, through Open-Meteo',
  'Height: about +10 % per 1,000 m (WHO 2002, Global Solar UV Index: a practical guide; Schmucki & Philipona 2002 measured 10.7 %)',
  'Snow: up to +25 % (measured +15 to 28 % under clear skies; Rengarajan et al. at Hoher Sonnblick; McKenzie et al. 1998)',
  'Correction structure: DWD’s UV forecast (Staiger & Koepke 2005, Meteorologische Zeitschrift)',
  'Sun and moon: Meeus 1998, Astronomical Algorithms',
];
