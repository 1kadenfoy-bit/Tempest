// "How it's calculated" for the temperature layer: each step the app takes
// with the model's numbers, as the code does it (core/temperature/*.ts,
// render/grid-gl/terrain-temperature-layer.ts, core/time/crossings.ts).
// Change this when the method changes. Equations and symbols are LaTeX.
import type { MethodPart } from '../contract';

export const method: readonly MethodPart[] = [
  {
    title: 'Temperature on the map and at the pin',
    equations: [String.raw`T = T_{k} + \dfrac{z - h_{k}}{h_{k+1} - h_{k}}\,\bigl(T_{k+1} - T_{k}\bigr)`],
    terms: [
      { symbol: 'T', meaning: 'The temperature shown, 2 m above the ground' },
      { symbol: 'z', meaning: 'Ground height: each map pixel’s from the terrain tiles, or the pin’s. Water on the map counts as sea level' },
      { symbol: 'h_{k}, h_{k+1}', meaning: 'Heights of the model’s two pressure levels just below and just above z' },
      { symbol: 'T_{k}, T_{k+1}', meaning: 'The model’s temperatures at those two levels' },
    ],
    note: 'This replaces the model’s own 2 m temperature, which sits on its smoothed ground. Below the lowest level or above the highest, the line through the nearest two levels carries on.',
  },
  {
    title: 'Between model points',
    when: 'On the map',
    equations: ['P = w_{1}P_{1} + w_{2}P_{2} + w_{3}P_{3} + w_{4}P_{4}'],
    terms: [
      { symbol: 'P', meaning: 'The column of level heights and temperatures used at a map pixel' },
      { symbol: String.raw`P_{1} \ldots P_{4}`, meaning: 'The model’s columns at the four sample points around the pixel (at most 5 × 5 points cover the screen)' },
      { symbol: String.raw`w_{1} \ldots w_{4}`, meaning: 'Each point’s share, by distance; together they make 1' },
    ],
    note: 'Columns are blended, never finished temperatures, so valley and ridge detail comes only from the ground height. The pin reads the column at its own spot.',
  },
  {
    title: 'Levels a model does not carry',
    when: 'US and European models',
    equations: [String.raw`x_{m} = x_{a} + f\,(x_{b} - x_{a})`, String.raw`f = \dfrac{\ln p_{m} - \ln p_{a}}{\ln p_{b} - \ln p_{a}}`],
    terms: [
      { symbol: 'x', meaning: 'A level’s height or temperature' },
      { symbol: 'f', meaning: 'How far the missing level sits between the two, measured in the logarithm of pressure' },
      { symbol: 'p_{m}', meaning: 'Pressure of the missing level (the app uses 14, from 1015 to 600 hPa)' },
      { symbol: 'p_{a}, p_{b}', meaning: 'The nearest levels the model has, one either side (the nearest two at the ends)' },
    ],
    note: 'An hour with fewer than 4 levels shows nothing.',
  },
  {
    title: 'Feels-like: wind chill',
    when: 'When T is 0 °C or below and V is 5 km/h or more',
    equations: [String.raw`W = 13.12 + 0.6215\,T - 11.37\,V^{0.16} + 0.3965\,T\,V^{0.16}`],
    terms: [
      { symbol: 'T', meaning: 'The terrain-corrected temperature (°C)' },
      { symbol: 'V', meaning: 'The model’s wind 10 m above its own ground (km/h)' },
    ],
    note: 'Environment Canada’s formula. The wind is not corrected to the terrain.',
  },
  {
    title: 'Feels-like: humidex',
    when: 'When T is 20 °C or above',
    equations: [String.raw`H = T + 0.5555\,(e - 10)`, String.raw`e = 6.11\,\exp\!\Bigl[5417.753\Bigl(\dfrac{1}{273.16} - \dfrac{1}{273.15 + T_{d}}\Bigr)\Bigr]`],
    terms: [
      { symbol: 'T', meaning: 'The terrain-corrected temperature (°C)' },
      { symbol: 'e', meaning: 'Water vapour pressure (hPa)' },
      { symbol: 'T_{d}', meaning: 'Dew point (°C), below' },
    ],
    note: 'Shown only when H is 25 or more and at least 1 above T. Otherwise feels-like is the air temperature.',
  },
  {
    title: 'Dew point',
    equations: [String.raw`T_{d} = \dfrac{243.04\,\gamma}{17.625 - \gamma}`, String.raw`\gamma = \ln\dfrac{RH}{100} + \dfrac{17.625\,T_{2m}}{243.04 + T_{2m}}`],
    terms: [
      { symbol: 'RH', meaning: 'The model’s relative humidity 2 m above its own ground (%)' },
      { symbol: 'T_{2m}', meaning: 'The model’s own 2 m temperature (°C), not terrain-corrected' },
    ],
    note: 'The Magnus formula. Used for humidex and shown in Today and Hourly detail.',
  },
  {
    title: 'Freezing level',
    equations: [String.raw`z_{0} = h_{k} + \dfrac{T_{k}}{T_{k} - T_{k+1}}\,\bigl(h_{k+1} - h_{k}\bigr)`],
    terms: [
      { symbol: 'z_{0}', meaning: 'Height where the air reaches 0 °C; the card shows it to the nearest 50 m' },
      { symbol: 'h_{k}, h_{k+1}', meaning: 'The lowest pair of levels where the column goes from 0 °C or above to below 0 °C, going up' },
      { symbol: 'T_{k}, T_{k+1}', meaning: 'The model’s temperatures at those two levels' },
    ],
    note: 'With no such pair the card shows a dash. The 0 °C line on the map is drawn where the map’s terrain temperature crosses 0.',
  },
  {
    title: 'Freeze-thaw times',
    equations: [String.raw`t_{0} = t_{1} + \dfrac{T_{1}}{T_{1} - T_{2}}\,\bigl(t_{2} - t_{1}\bigr)`],
    terms: [
      { symbol: 't_{1}, t_{2}', meaning: 'Two model hours in a row where the pin’s temperature is on opposite sides of 0 °C' },
      { symbol: 'T_{1}, T_{2}', meaning: 'The pin’s terrain-corrected temperature at those hours' },
    ],
    note: 'Rounded to the hour and shown as “about”. Highs, lows and averages use real model hours only. Between hours the map blends two hours’ columns for the picture only.',
  },
  {
    title: 'Zoomed out, or ECMWF IFS',
    when: 'Below zoom 4, or ECMWF IFS picked by hand',
    equations: ['T = T_{2m}'],
    terms: [
      { symbol: 'T_{2m}', meaning: 'The model’s own 2 m temperature, averaged over each map cell' },
    ],
    note: 'No terrain correction. Zoomed out, the pin stays corrected. ECMWF IFS has no height levels, so its map and pin both show its own value, marked “no terrain detail”.',
  },
];

export const sources: readonly string[] = [
  'Terrain temperature: the model’s pressure-level column read at the real ground height, after Windy’s terrain plugin (docs/reference); the TopoSCALE idea of Fiddes & Gruber 2014, Geoscientific Model Development',
  'Wind chill: Environment and Climate Change Canada, wind chill index (Osczevski & Bluestein 2005, Bulletin of the AMS)',
  'Humidex: Environment and Climate Change Canada (Masterton & Richardson 1979)',
  'Dew point: Magnus formula with Alduchov & Eskridge 1996 constants, J. Applied Meteorology',
];
