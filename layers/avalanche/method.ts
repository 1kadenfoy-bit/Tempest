// "How it's calculated" for avalanche (Kaden, Dec 15 2026, Round 9), as the
// code does it (core/avalanche/*.ts). Ratings are never re-scored. Equations
// and symbols are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Bands on the map',
    when: 'approximate',
    equations: [R`z_{\text{TL}} = z_{\text{tree}} \pm 200\ \text{m}`],
    terms: [
      { symbol: R`z_{\text{tree}}`, meaning: 'Typical treeline height for that part of BC, or for that latitude in the US' },
      { symbol: R`z_{\text{TL}}`, meaning: 'The treeline band; below it is below treeline, above it alpine' },
    ],
    note: 'Avalanche Canada gives the bands no fixed heights.',
  },
  {
    title: 'A slope’s colour',
    equations: [R`c(x) = D_{\text{band}(z(x)),\,d}`],
    terms: [
      { symbol: 'z(x)', meaning: 'Ground height at the spot' },
      { symbol: 'D', meaning: 'The rating issued for that band on day d, in the danger scale’s own colours' },
    ],
  },
  {
    title: 'Past days',
    equations: [R`D_{d} = \text{bulletin valid at noon on day } d`],
    terms: [
      { symbol: 'd', meaning: 'One of the 3 days before the current bulletin: the rating Avalanche Canada issued for that day, from its archive, as issued' },
    ],
  },
  {
    title: 'Along the route',
    equations: [R`D_{n} = D_{\text{band}(z_{n}),\,\text{day}(t_{n})}`],
    terms: [
      { symbol: 'D_{n}', meaning: 'For each 500 m of route: the rating for the band its middle lies in, on the day you are there. The ATES rating under it is the most serious published zone it crosses' },
    ],
  },
];

export const sources: readonly string[] = [
  'Ratings, problems and travel advice: Avalanche Canada forecasts and archive, and in the US the avalanche centres’ forecasts, as issued',
  'Danger scale: North American Public Avalanche Danger Scale (Statham et al. 2010; revised 2023)',
  'Terrain: Avalanche Terrain Exposure Scale (Statham et al. 2006; ATES v2, Statham & Campbell 2023), where Avalanche Canada publishes a rating',
];
