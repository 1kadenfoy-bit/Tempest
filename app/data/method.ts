// "How it's calculated" for the model list: how Auto picks, as core/sources/catalogue.ts (pickModels) and core/sources/plan.ts do it.
import type { MethodPage } from '../shell/method';

const R = String.raw;

export const AUTO_METHOD: MethodPage = {
  title: 'How Auto picks',
  method: [
    {
      title: 'For each place and time',
      equations: [R`m = \text{first of } (m_{1},\, m_{2},\, \dots)\ \text{with}`, R`p \in A_{m},\quad t \le t_{\text{end}}`],
      terms: [
        { symbol: R`m_{1}, m_{2}`, meaning: 'The region’s models, sharpest first, then a world model' },
        { symbol: 'A_{m}', meaning: 'The area the model covers. The place p has to be inside' },
        { symbol: R`t_{\text{end}}`, meaning: 'The last hour of its newest forecast. After it the next model takes over' },
      ],
      note: 'Over BC that is HRDPS for two days, then RDPS, then GDPS. In the northern US, Canada’s HRDPS goes before HRRR. A model whose newest forecast is too old is passed over.',
    },
    {
      title: 'Where two models meet',
      equations: [R`v(p) = v_{m(p)}(p)`],
      terms: [{ symbol: 'm(p)', meaning: 'Each spot shows one model only. They are never mixed, and the map marks the border' }],
    },
    {
      title: 'Age',
      equations: [R`\text{age} = t_{\text{now}} - t_{\text{run}}`],
      terms: [{ symbol: R`t_{\text{run}}`, meaning: 'When the model’s newest run started, not when it reached the app' }],
    },
  ],
  methodSources: ['Models: Environment and Climate Change Canada, NOAA, DWD and ECMWF, through Open-Meteo'],
};
