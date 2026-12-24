// "How it's calculated" for what the map itself works out: the snow on the ground
// (snow.ts), the lines (freezing-line.ts), the light (solar.ts) and the peaks (peaks.ts).
import type { MethodPage } from '../shell/method';

const R = String.raw;

export const MAP_METHOD: MethodPage = {
  title: 'Map options',
  method: [
    {
      title: 'Snow on the ground',
      when: 'the app’s own estimate',
      equations: [R`z_{\text{snow}} = \underset{z}{\arg\min}\ \bigl(n_{\text{white below}} + n_{\text{bare above}}\bigr)`],
      terms: [
        { symbol: R`z_{\text{snow}}`, meaning: 'The height the mountains are drawn white from, softened over 250 m either way' },
        { symbol: 'n', meaning: 'Forecast squares on the wrong side of the line. A square is white with 5 cm of snow or more' },
      ],
      note: 'The forecast gives one snow depth for each square, 2.5 km wide or more, for the day on the time line. One line stands for the country around the middle of the map, so shaded and windy slopes can differ. It is a picture, not a measurement: the weather stations measure.',
    },
    {
      title: 'Freezing line and rain/snow line',
      equations: [R`T(z) = 0\,^{\circ}\text{C}`, R`T_{w}(z) = 1\,^{\circ}\text{C}`],
      terms: [
        { symbol: 'T(z)', meaning: 'The forecast’s temperature by height; the line runs where the ground stands at that height' },
        { symbol: 'T_{w}(z)', meaning: 'The wet-bulb temperature by height, from the air and its humidity. At 1 °C about half of what falls is snow' },
      ],
    },
    {
      title: 'Peaks on the map',
      equations: [R`v_{\text{peak}} = v(z_{\text{peak}})`],
      terms: [
        { symbol: 'v', meaning: 'The layer’s own value there, at the peak’s height, at the time on the time line' },
      ],
      note: 'Up to three wear a label: those that stand out most as seen from the pin and are not hidden behind another ridge.',
    },
    {
      title: 'Day and night, and shadows',
      equations: [R`\sin a = \sin\varphi\,\sin\delta + \cos\varphi\,\cos\delta\,\cos H`],
      terms: [
        { symbol: 'a', meaning: 'The sun’s height over the horizon. Ground is in shade where a ridge stands higher than that towards the sun' },
        { symbol: R`\varphi, \delta, H`, meaning: 'Latitude, the sun’s declination for the day, and the hour angle' },
      ],
    },
  ],
  methodSources: ['Ground heights: Mapterhorn', 'Snow depth: HRDPS (Environment and Climate Change Canada), GFS (NOAA)', 'Sun: the usual low-precision solar position formulas, good to about 0.01°'],
};
