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
      title: '3D trees',
      when: 'around The Black Tusk',
      equations: [R`n = N \min\!\left(1, \left(\tfrac{p}{p_0}\right)^{1.6}\right)`],
      terms: [
        { symbol: 'n', meaning: 'Trees drawn, of the N the survey saw there' },
        { symbol: 'p_0', meaning: '11 points in open forest, up to 20 in thick forest' },
        { symbol: 'p', meaning: 'How tall a 20 m tree is on the screen, in points. Below 3 none are drawn' },
      ],
      note: 'Each tree is a high spot in a map of tree heights, about 1 m sharp, that Meta and the World Resources Institute worked out from satellite pictures. It misses trees standing under or close against a taller one, so where it shows forest of 12 m or more, the app adds trees in the gaps; their exact places are not measured. The shape and width are the app’s own.',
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
  methodSources: ['Ground heights: Mapterhorn', 'Tree heights: Meta and World Resources Institute, CHMv2', 'Snow depth: HRDPS (Environment and Climate Change Canada), GFS (NOAA)', 'Sun: the usual low-precision solar position formulas, good to about 0.01°'],
};
