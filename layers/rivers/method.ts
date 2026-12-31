// "How it's calculated" for the Rivers layer: what the app does, as the code
// does it (core/rivers, tools/rivers). Equations and symbols are LaTeX. Change
// this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'High or low, the colours',
    equations: [R`p = \dfrac{\text{days with less flow}}{\text{all days since 2014}}`],
    terms: [{ symbol: 'p', meaning: 'Where the river stands in its own record: 0 its lowest day, 1 its highest' }],
    note: 'The ten colour steps change at 2, 10, 25, 50, 75, 90, 97, 99 and 99.8 days in 100. A quiet creek and the Fraser can have the same colour: each is told against itself.',
  },
  {
    title: 'Flow, the next 10 days',
    when: 'at 325 gauges in BC and a few thousand in the US',
    equations: [R`Q(t) = F(t)\,\left(\dfrac{Q_{now}}{F_{now}}\right)^{e^{-(t - now)/240\,h}}`],
    terms: [
      { symbol: 'F', meaning: 'The BC River Forecast Centre’s forecast (its CLEVER model), or in the US the National Weather Service’s, m³/s' },
      { symbol: R`Q_{now}`, meaning: 'What the gauge measured last' },
      { symbol: R`F_{now}`, meaning: 'What the forecast said for that moment; corrected by up to 4 times' },
    ],
    note: 'So the forecast goes on from the real river. Its upper bound is the dashed outline. The US forecasts come without one, reach 3 to 10 days, and have not been checked against the rivers. BC’s: checked on one forecast over three quiet days in December 2026: typically 6 to 7% off a day ahead, no better than saying the river stays as it is. No storm has been checked yet, and that is where a forecast matters.',
  },
  {
    title: 'Water level',
    when: 'ahead, from the flow',
    equations: [R`h = h_0 + \left(\dfrac{Q}{a}\right)^{1/b} + c`],
    terms: [
      { symbol: 'h_0', meaning: 'The level where the river would stop flowing' },
      { symbol: R`a,\ b`, meaning: 'Fitted to the last four years of this gauge’s own readings (in the US, to one hour of every other week)' },
      { symbol: 'c', meaning: 'What makes it meet the last level measured' },
    ],
    note: 'Typically 1 to 2 cm off the gauge, up to 25 cm at a few. Depth is the level above h₀: it is for the gauge, not for the middle of a rapid.',
  },
  {
    title: 'Flow without a gauge',
    when: 'in Canada and the US',
    equations: [R`Q = \sum Q_{up} + s\left(Q_{down} - \sum Q_{up} - \sum Q_{other}\right)`, R`s = \dfrac{M - \sum M_{up}}{M_{down} - \sum M_{up} - \sum M_{other}}`, R`M = A\,y`],
    terms: [
      { symbol: 'Q_{down}', meaning: 'The first gauge down the river, m³/s' },
      { symbol: R`Q_{up},\ Q_{other}`, meaning: 'The first gauge up each branch above, and up each other branch that joins before the gauge below' },
      { symbol: 's', meaning: 'This place’s share of what comes in between' },
      { symbol: 'M', meaning: 'The flow the land above usually yields' },
      { symbol: R`A,\ y`, meaning: 'That land, from the survey in BC and from GEOGLOWS elsewhere, and the water each km² of it yields, from GEOGLOWS’s model of past rain, snow and melt' },
    ],
    note: 'Averaged with two simpler ways, one gauge’s flow times M over its own M, and the same from the five gauges nearby. The surer way counts for more. In BC no gauge counts across a dam’s lake; elsewhere dams are not known to it. Tested on 8,475 gauges, each hidden in turn, on 24 days from 2023 on: typically 10% off between two gauges, 38% on a branch told from its fork, 30% from one gauge on the same river and 60% from rivers nearby. The likely range held the real flow 82 times in 100. It is drawn wider in the dry west, where farms and dams take much of the water. What makes an estimate worse is less the distance than how much larger or smaller the river is at the gauge. Water takes hours to come down, which is not counted, so a fast rise is less sure.',
  },
  {
    title: 'High or low without a gauge',
    equations: [R`p = \dfrac{\sum w_i\,p_i}{\sum w_i}`, R`w_i = \dfrac{1}{d_i + 25\,\left|\ln(A_i / A)\right| + 10}`],
    terms: [
      { symbol: 'p_i', meaning: 'Where each of the five nearest gauges stands in its own record' },
      { symbol: 'd_i', meaning: 'How far away it is, km' },
      { symbol: R`A_i,\ A`, meaning: 'The land it drains, and the land this river drains' },
    ],
    note: 'Tested at gauges as if they had none: the right one of five classes 64 times in 100, and within one class 96 times (in the rest of Canada 64 and 94). Dams are not known to it.',
  },
  {
    title: 'What feeds it',
    equations: [R`M = \min\left(3.5\,\max(T, 0),\ S\right)`],
    terms: [
      { symbol: 'M', meaning: 'Snowmelt, mm of water a day' },
      { symbol: 'T', meaning: 'Forecast air temperature, °C, at up to five places on the land that drains here' },
      { symbol: 'S', meaning: 'Water in the snow lying there' },
    ],
    note: 'A usual rule of thumb for snowmelt, not checked here. Rain and new snow are the forecast’s own.',
  },
];

export const sources: readonly string[] = [
  'Water Survey of Canada, live river gauges, daily means since 2014 and of the past year, and monthly means over all years on record',
  'US Geological Survey, Water Data for the Nation, live river gauges and daily means, public domain',
  'US National Weather Service, River Forecast Centers, river forecasts, public domain',
  'BC River Forecast Centre, CLEVER model, 10-day forecast',
  'BC Freshwater Atlas, river lines, Open Government Licence – British Columbia',
  'OpenStreetMap, through Protomaps, river lines outside BC, ODbL',
  'GEOGLOWS v2 (TDX-Hydro), drained land, CC BY-SA 4.0',
  'BC Freshwater Atlas and BC Geographical Names, where rapids are',
  'BC Whitewater, the flows at which the Elaho and Squamish change class; trip reports, names and classes of rapids',
];
