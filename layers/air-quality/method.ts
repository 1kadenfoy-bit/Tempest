// "How it's calculated" for air quality (Kaden, Dec 15 2026, Round 9), as the
// code does it (core/air/*.ts). Equations and symbols are LaTeX. Change this
// when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Smoke near the ground',
    equations: [R`c = \mathrm{PM}_{2.5}(x,\,t)`],
    terms: [
      { symbol: 'c', meaning: 'Fine particles (µg/m³) at the surface: wildfire smoke from ECCC’s FireWork in Canada and the US, the model’s PM2.5 elsewhere. Shown as given' },
    ],
  },
  {
    title: 'AQHI',
    equations: [R`\mathrm{AQHI} = \text{ECCC forecast for the area}`],
    terms: [
      { symbol: R`\mathrm{AQHI}`, meaning: 'Not computed by the app: the value ECCC issues, with its risk words' },
    ],
  },
  {
    title: 'AQI, in the US',
    equations: [R`\mathrm{AQI} = \text{AirNow value for the area}`],
    terms: [
      { symbol: R`\mathrm{AQI}`, meaning: 'Not computed by the app: the US index of the nearest reporting area, measured or forecast for the day, with its own words. Its scale runs to 500 and is not the AQHI’s' },
    ],
  },
  {
    title: 'Fires nearby',
    equations: [R`d = \lVert x_{\text{fire}} - x_{\text{pin}} \rVert \le 50\ \text{km}`],
    terms: [
      { symbol: 'd', meaning: 'Distance from the pin to each fire of BC Wildfire Service or the US National Interagency Fire Center burning on the day shown' },
    ],
  },
  {
    title: 'Along the route',
    equations: [R`c_{n} = c\bigl(x_{\text{pin}},\ \lfloor t_{n} \rfloor\bigr)`],
    terms: [
      { symbol: 'c_{n}', meaning: 'The pin’s forecast for the hour you reach each point; the forecast has no heights at a point, so it stands for the whole route' },
    ],
  },
];

export const sources: readonly string[] = [
  'Smoke: ECCC FireWork (RAQDPS-FW) model (Pavlovic et al. 2016, J. Air & Waste Management Association); CAMS elsewhere',
  'AQHI: Stieb et al. 2008, J. Air & Waste Management Association; values as issued by ECCC',
  'AQI: US EPA AirNow with state, tribal and local agencies, preliminary, as issued',
  'Fires: BC Wildfire Service current fire locations; in the US the interagency list (WFIGS), without fires under an acre that are older than a week',
];
