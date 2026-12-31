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
      equations: [R`z_{\text{snow}} = \underset{z}{\arg\min}\ \bigl(w_{\text{white below}} + w_{\text{bare above}}\bigr)`, R`w_{\text{square}} = \tfrac{1}{n} \qquad w_{\text{station}} = 0.3\, e^{-(d/40\,\text{km})^2}`],
      terms: [
        { symbol: R`z_{\text{snow}}`, meaning: 'The height the mountains are drawn white from, softened over 150 m either way' },
        { symbol: 'w', meaning: 'The weight of everything on the wrong side of the line. A forecast square or a station is white with 5 cm of snow or more' },
        { symbol: 'n', meaning: 'Forecast squares within 25 km' },
        { symbol: 'd', meaning: 'How far off a weather station that measures snow is, up to 90 km. For days to come it counts half as much for each day ahead' },
      ],
      note: 'The forecast gives one snow depth for each square, 2.5 km wide or more, for the day on the time line. The line is worked out every quarter of a degree (18 to 28 km here) and blended between, so shaded and windy slopes can differ. Checked against 83 BC stations on December 24, 2026, each left out in turn, it told snow from bare ground at about 19 in 20. It is a picture, not a measurement.',
    },
    {
      title: '3D landscapes',
      when: 'in Canada',
      equations: [R`n = N \min\!\left(1, \left(\tfrac{p}{p_0}\right)^{1.6}\right)`],
      terms: [
        { symbol: 'n', meaning: 'Trees drawn, of the N that stand there' },
        { symbol: 'p_0', meaning: '11 points in open forest, up to 20 in thick forest' },
        { symbol: 'p', meaning: 'How tall a 20 m tree is on the screen, in points. Below 1.2 none are drawn' },
      ],
      note: 'What covers the ground (needle forest, leafy forest, shrubs, grass, crops, wetland, tundra, rock) comes from Canada’s 2020 land cover map and the US National Land Cover Database (2021; Alaska 2016, Hawaii 2001), one class for each 30 m. Which of eleven landscapes a place belongs to comes from the world’s ecoregions, softened over about 10 km. Which plants grow there, how many and how tall are typical figures for that landscape, thinner near the treeline; each one’s exact place, and which crop a field grows, are the app’s own. The season follows typical dates for the landscape, not this year’s weather. Small things such as grass and bales are drawn up to twice their size from further off. Around The Black Tusk each tree is a real one: a high spot in a map of tree heights, about 1 m sharp, that Meta and the World Resources Institute worked out from satellite pictures. It misses trees standing under or close against a taller one, so where it shows forest of 12 m or more, the app adds trees in the gaps; their exact places are not measured. The shape and width are the app’s own.',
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
  methodSources: ['Ground heights: Mapterhorn', 'What covers the ground: 2020 Land Cover of Canada (Natural Resources Canada); National Land Cover Database (US Geological Survey)', 'Landscapes: RESOLVE Ecoregions 2017', 'Tree heights around The Black Tusk: Meta and World Resources Institute, CHMv2', 'Snow depth: HRDPS (Environment and Climate Change Canada), GFS (NOAA)', 'Sun: the usual low-precision solar position formulas, good to about 0.01°'],
};
