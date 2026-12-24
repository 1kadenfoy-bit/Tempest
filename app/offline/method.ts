// "How it's calculated" for Save for offline and the saved areas, as core/offline/save-plan.ts and app/offline/engine.ts do it.
import type { MethodPage } from '../shell/method';

const R = String.raw;

export const SAVE_METHOD: MethodPage = {
  title: 'Save for offline',
  method: [
    {
      title: 'Download size',
      equations: [R`B = B_{\text{map}} + B_{\text{ground}} + B_{\text{weather}}`],
      terms: [
        { symbol: R`B_{\text{map}}`, meaning: 'The map pieces that touch your shape, as large as they are stored' },
        { symbol: R`B_{\text{ground}}`, meaning: 'The ground’s heights: the number of pieces, about 140 kB each' },
        { symbol: R`B_{\text{weather}}`, meaning: 'The forecast for the layers and hours you tick' },
      ],
    },
    {
      title: 'Weather',
      equations: [R`B_{\text{weather}} = 4\,n_{\text{values}}\,n_{\text{hours}}\,n_{\text{squares}}`],
      terms: [
        { symbol: '4', meaning: 'Bytes in one number' },
        { symbol: R`n_{\text{values}}`, meaning: 'What the layers need, such as temperature at each height. A value two layers share is saved once' },
        { symbol: R`n_{\text{squares}}`, meaning: 'The model’s grid squares over the area. A sharper model has more' },
      ],
      note: 'An estimate until the save is done. The saved areas list shows the real size.',
    },
    {
      title: 'Area',
      equations: [R`A = \tfrac{1}{2}\,\Bigl\lvert \sum_{i} (x_{i}\,y_{i+1} - x_{i+1}\,y_{i}) \Bigr\rvert`],
      terms: [{ symbol: 'x_{i}, y_{i}', meaning: 'The corners of the shape you drew, in km' }],
    },
  ],
  methodSources: ['Sizes: the app’s own map files and each model’s grid'],
};
