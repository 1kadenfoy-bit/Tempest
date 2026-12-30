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
    title: 'Feels-like, Simple model: wind chill',
    when: 'When T is 0 °C or below and V is 5 km/h or more',
    equations: [String.raw`W = 13.12 + 0.6215\,T - 11.37\,V^{0.16} + 0.3965\,T\,V^{0.16}`],
    terms: [
      { symbol: 'T', meaning: 'The terrain-corrected temperature (°C)' },
      { symbol: 'V', meaning: 'The wind at that ground height (km/h), as the Wind layer shows it' },
    ],
    note: 'Environment Canada’s formula. A ridge above the model’s smoothed ground gets the stronger wind of its own height; at or below that ground it is the model’s 10 m wind. Zoomed far out the map uses the model’s own 10 m wind.',
  },
  {
    title: 'Feels-like, Simple model: humidex',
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
    title: 'Feels-like as Air + Wind + Humidity + Sky',
    when: 'UTCI, IREQ and HSDA (the Simple model: wind chill is the wind’s part, humidex the humidity’s, the sky 0)',
    equations: [String.raw`F = T + \Delta_{W} + \Delta_{H} + \Delta_{S}`, String.raw`\Delta_{W} = \tfrac{1}{3}\bigl[F(W) - F(\varnothing)\bigr] + \tfrac{1}{6}\bigl[F(W,H) - F(H)\bigr] + \tfrac{1}{6}\bigl[F(W,S) - F(S)\bigr] + \tfrac{1}{3}\bigl[F(W,H,S) - F(H,S)\bigr]`],
    terms: [
      { symbol: 'F', meaning: 'The model’s feels-like; F(W, H) is it with the real wind and humidity, calm air and shade for the rest' },
      { symbol: 'F(\\varnothing)', meaning: 'Calm, 50% humidity, shade: the air itself for IREQ and HSDA (UTCI’s calm is 0.5 m/s; the difference goes with the wind)' },
      { symbol: String.raw`\Delta_{W}, \Delta_{H}, \Delta_{S}`, meaning: 'The wind’s, humidity’s and sky’s parts; humidity and sky the same way as the wind' },
    ],
    note: 'Each factor’s fair share (the Shapley value), so the parts always add up to the total whatever order they are taken in. Rounded to whole degrees with the leftover given to the largest part.',
  },
  {
    title: 'UTCI',
    when: 'Feels-like model UTCI, −50 to 50 °C',
    equations: [String.raw`F = T + f\bigl(T,\ v_{10},\ T_{mrt} - T,\ p_{v}\bigr)`],
    terms: [
      { symbol: 'f', meaning: 'Bröde’s published polynomial of 211 terms, standing in for the Fiala body model with UTCI’s own clothing' },
      { symbol: 'v_{10}', meaning: 'Wind 10 m above the ground (m/s), held to 0.5 to 17' },
      { symbol: 'T_{mrt}', meaning: 'Mean radiant temperature, below' },
      { symbol: 'p_{v}', meaning: 'Water vapour pressure (kPa)' },
    ],
    note: 'A person walking at 4 km/h, dressed as people in European cities dress for the temperature.',
  },
  {
    title: 'IREQ',
    when: 'Feels-like model IREQ, 10 °C and colder',
    equations: [String.raw`I_{cl}\bigl(F,\ 0.4,\ 50\%,\ F\bigr) = I_{cl}\bigl(T,\ v,\ RH,\ T_{mrt}\bigr)`],
    terms: [
      { symbol: 'I_{cl}', meaning: 'The clothing (clo) a person needs to be comfortable: ISO 11079’s heat balance with skin at 35.7 − 0.0285 M' },
      { symbol: 'v', meaning: 'Wind at the body: 0.68 of the 10 m wind (held to 0.4 to 18 m/s)' },
      { symbol: 'RH', meaning: 'The model’s 2 m relative humidity' },
    ],
    note: 'F is the calm, shaded temperature at which a walker (135 W/m², 4 km/h) needs the same clothing as now. The outer layer stops the wind. Standing (80 W/m²), walking and active (260 W/m²) each show their clothing and an outfit that gives it.',
  },
  {
    title: 'HSDA',
    when: 'Feels-like model HSDA, 10 to 50 °C',
    equations: [String.raw`T_{cf}\bigl(F,\ 0.45,\ 50\%,\ F\bigr) = T_{cf}\bigl(T,\ v,\ RH,\ T_{mrt}\bigr)`, String.raw`T_{cf} = 36.75 + 0.004\,M + 0.0025\,U R + 0.0011\,H + 0.8\,e^{0.0047\,(E_{req} - E_{max})}`],
    terms: [
      { symbol: 'T_{cf}', meaning: 'Where the core temperature levels off (°C), US Army Heat Strain Decision Aid' },
      { symbol: 'M', meaning: 'Work (W): walking is 135 W/m² over 1.8 m²' },
      { symbol: 'U R', meaning: 'Sun absorbed through the clothing (W), from T_{mrt}' },
      { symbol: 'H', meaning: 'Heat gained from the air through the clothing (W), negative when cooler than skin' },
      { symbol: String.raw`E_{req}, E_{max}`, meaning: 'Sweat the body needs to evaporate, and the most the air and clothing let it (W)' },
    ],
    note: 'In shorts and a t-shirt, used to the heat; wind at the body held to 0.45 to 9 m/s. Each activity also shows its sweat (Shapiro 1995) and, from 38 °C, its core temperature.',
  },
  {
    title: 'Sky: mean radiant temperature',
    when: 'UTCI, IREQ and HSDA',
    equations: [String.raw`T_{mrt} = \sqrt[4]{\dfrac{0.7\,\bigl(0.5\,D + 0.5\,\alpha G + f_{p} I\bigr) + 0.97\,\bigl(0.5\,L_{\downarrow} + 0.5\,L_{\uparrow}\bigr)}{0.97\,\sigma}}`],
    terms: [
      { symbol: 'G', meaning: 'The model’s sunshine on flat ground (W/m²), the hour before the step' },
      { symbol: 'D, I', meaning: 'Its diffuse part and the sun’s direct beam (Erbs 1982)' },
      { symbol: String.raw`\alpha`, meaning: 'Ground reflecting 20%' },
      { symbol: 'f_{p}', meaning: 'Share of a standing person facing the sun: 0.308 cos(h(0.998 − h²/50000)), h the sun’s height' },
      { symbol: String.raw`L_{\downarrow}`, meaning: 'Warmth from the sky: clear-sky (Prata 1996) filled in by the model’s cloud cover' },
      { symbol: String.raw`L_{\uparrow}`, meaning: 'Warmth from the ground, taken at air temperature' },
    ],
    note: 'Open ground, no shade. Without the model’s sunshine and cloud (saved areas, or no answer), Sky shows a dash and the rest is worked out in the shade.',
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
  'UTCI: Bröde et al. 2012, Int J Biometeorology 56:481–494; polynomial as in pythermalcomfort 4.9.1 and thermofeel 2.3.0',
  'IREQ: ISO 11079:2007, Ergonomics of the thermal environment, cold stress (Annex A), as ported in pythermalcomfort 4.9.1',
  'HSDA: Potter et al. 2017, J Thermal Biology 64:78–85; USARIEM technical report T21-05 (Potter, Blanchard, Friedl, Hunt, Xu)',
  'Sweat: Shapiro, Pandolf & Goldman 1982/1995, sweat rate prediction',
  'Mean radiant temperature: VDI 3787 Part 2 (2008); Erbs, Klein & Duffie 1982; Prata 1996; Crawford & Duchon 1999',
  'Clothing warmth of outfits: thermal manikin measurements (Nomoto et al.), as in pythermalcomfort’s JOS-3 tables',
];
