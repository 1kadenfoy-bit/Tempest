// "How it's calculated" for precipitation (Kaden, Dec 15 2026, Round 9): what
// the app does with the model's water, as the code does it
// (core/precip/type.ts, core/temperature/wet-bulb.ts, core/precip/by-elevation.ts,
// core/routes/weather.ts). Equations and symbols are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Rate',
    equations: [R`r = \dfrac{P}{\Delta t}`],
    terms: [
      { symbol: 'r', meaning: 'The rate shown (mm/h; snow as cm/h, below)' },
      { symbol: 'P', meaning: 'Water the model gives for its step (mm)' },
      { symbol: R`\Delta t`, meaning: 'The step length (h)' },
    ],
    note: 'Under 0.1 mm/h counts as dry.',
  },
  {
    title: 'Rain or snow at a height',
    equations: [R`s = \min\!\bigl(1,\ \max(0,\ 1.5 - T_{w}(z))\bigr)`],
    terms: [
      { symbol: 's', meaning: 'Share falling as snow: all snow at a wet-bulb of 0.5 °C or below, all rain from 1.5 °C. Over 80 % is snow, under 20 % rain, between is mixed' },
      { symbol: 'T_{w}(z)', meaning: 'Wet-bulb temperature at height z, from the same hour’s temperature and humidity on the model’s pressure levels' },
    ],
    note: 'The snow line is where the wet-bulb temperature is 1.0 °C, the middle of the mixed band (0.5 °C until Dec 15 2026). Without humidity in the column the model’s own snow share is used.',
  },
  {
    title: 'Wet-bulb temperature',
    equations: [R`T_{w} = T\arctan\!\bigl(0.151977\sqrt{RH + 8.313659}\bigr) + \arctan(T + RH) - \arctan(RH - 1.676331) + 0.00391838\,RH^{3/2}\arctan(0.023101\,RH) - 4.686035`],
    terms: [
      { symbol: 'T', meaning: 'Air temperature at the height (°C)' },
      { symbol: 'RH', meaning: 'Relative humidity at the height (%)' },
    ],
    note: 'Stull’s formula, good to about 0.3 °C for ordinary humidity.',
  },
  {
    title: 'Snow depth',
    when: 'Kuchera ratio (the default; 10:1 and 7:1 can be picked)',
    equations: [R`S = \dfrac{P\,s\,R}{10}`, R`R = \begin{cases} 12 + 2\,(271.16 - T_{\max}) & T_{\max} > 271.16 \\ 12 + (271.16 - T_{\max}) & \text{otherwise} \end{cases}`],
    terms: [
      { symbol: 'S', meaning: 'New snow (cm)' },
      { symbol: 's', meaning: 'Snow share: on the card and the height rows, 80 % or more counts as all snow and 20 % or less as all rain; along the route it is used as it is' },
      { symbol: 'R', meaning: 'Snow ratio, kept between 3 and 30' },
      { symbol: R`T_{\max}`, meaning: 'Warmest air in the column above the ground, up to 600 hPa (Kuchera used 500 hPa), in K' },
    ],
  },
  {
    title: 'Peak, mid and base',
    equations: [R`z_{\text{peak}},\ z_{\text{mid}},\ z_{\text{base}}`],
    terms: [
      { symbol: 'z', meaning: 'Heights from the region’s valley top and alpine bottom: 300 m above the alpine bottom, halfway between, and half the valley top. The pin’s own height replaces the row it falls in' },
    ],
    note: 'Each row uses the model cell’s water at the pin; only the rain or snow split changes with height.',
  },
  {
    title: 'Along the route',
    equations: [R`A_{n} = \sum_{|t - t_{n}| \le 1.5\,\text{h}} P(t)\ \text{split at } z_{n}`],
    terms: [
      { symbol: 'A_{n}', meaning: 'What falls at a route point in the 3 hours around its arrival time: snow in cm, rain in mm' },
      { symbol: 'z_{n}', meaning: 'The point’s height; t_n its arrival time' },
    ],
    note: 'The pin’s model column stands for the whole route, with the Kuchera ratio whatever the setting. Each bar is 500 m of route and shows the most at any point on it.',
  },
];

export const sources: readonly string[] = [
  'Rain or snow threshold: Sims & Liu 2015, J. Hydrometeorology (wet-bulb 50 % snow near 1 °C over land); Jennings et al. 2018, Nature Communications',
  'Wet-bulb temperature: Stull 2011, J. Applied Meteorology and Climatology',
  'Snow ratio: the Kuchera method, as used by NOAA forecasters and Pivotal Weather',
  'Water: the model’s own precipitation (HRDPS, RDPS, GDPS from ECCC; others through Open-Meteo)',
];
