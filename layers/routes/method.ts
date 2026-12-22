// "How it's calculated" for routes (Kaden, Dec 15 2026, Round 9), as the code
// does it (core/routes/route.ts, core/routes/weather.ts). Equations and symbols
// are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Moving time, hiking',
    when: 'Tobler’s hiking function, for every 20 m of route',
    equations: [R`v = 6\,e^{-3.5\,\lvert m + 0.05 \rvert}`, R`t = \dfrac{d}{v}`],
    terms: [
      { symbol: 'v', meaning: 'Walking speed (km/h): about 5 on the flat, 6 on a gentle descent, slower on steep ground up or down' },
      { symbol: 'm', meaning: 'The stretch’s slope, rise over run, from the terrain' },
      { symbol: 't, d', meaning: 'Hours and km for the stretch' },
    ],
  },
  {
    title: 'Moving time, ski touring',
    when: 'Munter method',
    equations: [R`t_{\uparrow} = \dfrac{d + h^{+}/100}{4}`, R`t_{\downarrow} = \dfrac{d + h^{-}/100}{10}`],
    terms: [
      { symbol: 'h^{+}, h^{-}', meaning: 'Metres climbed and descended' },
      { symbol: R`4, 10`, meaning: 'Units an hour up and down; a unit is 1 km or 100 m of height' },
    ],
  },
  {
    title: 'Arrival time at a point',
    equations: [R`t_{n} = t_{0} + k \sum_{j \le n} t_{j}`],
    terms: [
      { symbol: 't_{0}', meaning: 'The start time you set' },
      { symbol: 'k', meaning: 'Pace: 1.25 relaxed, 1 moderate, 0.8 fast' },
    ],
  },
  {
    title: 'Slope on the graph',
    equations: [R`g = 100\,\dfrac{\lvert\Delta z\rvert}{\Delta x}\ \%`],
    terms: [
      { symbol: R`\Delta z, \Delta x`, meaning: 'Height change and length over about 250 m of route, so switchbacks and terrain pixels do not stripe it' },
    ],
  },
  {
    title: 'Weather at a key point',
    equations: [R`T_{n} = T\bigl(z_{n},\,t_{n}\bigr)`],
    terms: [
      { symbol: 'T_{n}', meaning: 'The temperature from the pin’s model column at the point’s height z_n and arrival time t_n; snow and wind are read the same way, snow over the 3 hours around' },
    ],
    note: 'Watch shows one line when it matters: avalanche danger 4 or 5 for the point’s band, gusts of 60 km/h or more, 2 mm or more of rain where the model has snow lying, or after dark (sun 6° below the horizon).',
  },
  {
    title: 'How exact',
    when: 'heights every 20 m, trail line ±5–10 m',
    equations: [R`\Delta d \approx \pm 3\,\%,\quad \Delta h^{+} \approx \pm 10\,\%,\quad \Delta t \approx \pm 25\,\%`],
    terms: [
      { symbol: R`\Delta d`, meaning: 'Distance: the mapped line cuts some bends' },
      { symbol: R`\Delta h^{+}`, meaning: 'Climb: heights are smoothed over about 100 m, so small ups and downs are missed' },
      { symbol: R`\Delta t`, meaning: 'Time: people differ, and pace rules are about this far off' },
    ],
  },
  {
    title: 'No route picked',
    equations: [R`\text{nearest peak} \leftarrow \text{pin} \to \text{valley floor}`],
    terms: [
      { symbol: R`\text{peak}`, meaning: 'The nearest named peak within 15 km, at least 150 m higher than the pin and 400 m away' },
      { symbol: R`\text{valley floor}`, meaning: 'The lowest ground within 3 km of the pin' },
    ],
    note: 'Every layer’s Along the route chart reads this route until one is picked. Distances and arrival times count from the pin, up to the peak one way and down to the valley the other.',
  },
];

export const sources: readonly string[] = [
  'Walking speed: Tobler 1993, Three presentations on geographical analysis and modeling (NCGIA)',
  'Ski touring: Munter, 3×3 Lawinen (2003)',
  'Trails and starts: OpenStreetMap through Protomaps; heights: Mapterhorn terrain',
];
