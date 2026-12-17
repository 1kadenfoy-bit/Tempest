// "How it's calculated" for wind (Kaden, Dec 15 2026, Round 9), as the code
// does it (core/wind/wind.ts, layers/wind/index.ts). Equations and symbols are
// LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Wind at the terrain',
    equations: [R`\vec{v}(z) = \vec{v}_{k} + \dfrac{z - h_{k}}{h_{k+1} - h_{k}}\,\bigl(\vec{v}_{k+1} - \vec{v}_{k}\bigr)`],
    terms: [
      { symbol: R`\vec{v}`, meaning: 'Wind as east and north parts, never as speed, so a turning wind blends right' },
      { symbol: 'z', meaning: 'The real ground height' },
      { symbol: 'h_{k}', meaning: 'Heights in the model’s column: 10 m above its own smoothed ground, then each pressure level' },
    ],
    note: 'Below 10 m above the model’s ground it is the model’s 10 m wind; above the top level it holds the top level.',
  },
  {
    title: 'Speed and direction',
    equations: [R`V = \sqrt{u^{2} + v^{2}}`, R`\theta = \operatorname{atan2}(-u,\,-v)`],
    terms: [
      { symbol: 'u, v', meaning: 'East and north parts at the ground' },
      { symbol: R`\theta`, meaning: 'Where the wind comes from; arrows point where it blows' },
    ],
  },
  {
    title: 'Gusts',
    equations: [R`G = \max\bigl(V,\ fV,\ V + g_{10} - V_{10}\bigr)`, R`f = \min\!\Bigl(1.5,\ \max\bigl(1,\ \dfrac{g_{10}}{\max(V_{10},\,5)}\bigr)\Bigr)`],
    terms: [
      { symbol: 'g_{10}, V_{10}', meaning: 'The model’s 10 m gust and wind at its own ground' },
      { symbol: 'f', meaning: 'Gust factor, at most 1.5: exposed ridges see about 1.3 to 1.6' },
    ],
  },
  {
    title: 'Bars',
    equations: [R`L = \min_{\text{bar}} V,\quad H = \max_{\text{bar}} G,\quad \bar{V} = \operatorname{mean}_{\text{bar}} V`],
    terms: [
      { symbol: 'L, H', meaning: 'Bottom and top of a bar: the calmest hour’s wind and the strongest gust' },
      { symbol: R`\bar{V}`, meaning: 'The tick and the number: the average wind' },
    ],
    note: 'No arrow when the average is under 3 km/h. Along the route, each 500 m bar runs from the calmest to the strongest wind at its points’ heights and arrival times, with the gust as a whisker above it.',
  },
];

export const sources: readonly string[] = [
  'Wind at the terrain: the model’s pressure-level column read at the ground height, the same column method as Temperature (Windy’s terrain plugin, docs/reference)',
  'Gust factors on exposed ground: Wieringa 1973, Boundary-Layer Meteorology; WMO guidelines on converting between wind averaging periods (WMO/TD-1555, 2010)',
  'Direction: meteorological convention, WMO No. 8',
];
