// "How it's calculated" for the Waves layer: what the app does, as the code
// does it (core/waves). Equations and symbols are LaTeX. Change this when the
// method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Height',
    when: 'oceans and the Great Lakes',
    equations: [R`H = \sqrt{H_{swell}^2 + H_{second}^2 + H_{wind}^2}`, R`H_{biggest} \approx 1.5\,H`],
    terms: [
      { symbol: 'H', meaning: 'Average of the highest third of the waves, as every forecast gives it (m)' },
      { symbol: R`H_{swell},\ H_{second}`, meaning: 'Waves from storms far away' },
      { symbol: 'H_{wind}', meaning: 'Waves the wind makes here' },
    ],
    note: 'Straight from the wave model: Environment Canada’s coastal one for the first 2 days near Canada, Météo-France’s after that and elsewhere. Checked at 13 BC buoys from November 28 to December 26 2026, a day or two ahead: typically 9 to 17% off on the open coast, 15 cm in the Strait of Georgia. The 1.5 is what the same buoys measured over 20 minutes. Over hours, one wave can reach twice the height.',
  },
  {
    title: 'Lakes and inlets',
    when: 'where no wave model reaches',
    equations: [R`u_* = U\sqrt{0.001\,(1.1 + 0.035\,U)}`, R`X = \min\!\left(X_{shore},\ 0.00523\,\dfrac{u_*^2}{g}\left(\dfrac{g\,t}{u_*}\right)^{1.5}\right)`, R`H = 0.0413\,\dfrac{u_*^2}{g}\sqrt{\dfrac{g\,X}{u_*^2}}`, R`T = 0.651\,\dfrac{u_*}{g}\left(\dfrac{g\,X}{u_*^2}\right)^{1/3}`],
    terms: [
      { symbol: 'U', meaning: 'Average wind over the last t hours, 10 m over the water (m/s)' },
      { symbol: 'X_{shore}', meaning: 'Open water between here and the shore the wind comes from (m)' },
      { symbol: 't', meaning: 'Hours it has blown, 1 to 10; the one that makes the highest waves counts' },
      { symbol: 'T', meaning: 'Seconds between crests' },
      { symbol: 'g', meaning: 'Gravity, 9.81 m/s²' },
    ],
    note: 'The wind needs distance and time. Whichever runs out first sets the height. Tried on a year of readings at a Lake Champlain buoy with measured wind: typically 4 cm off. Not yet tried at a BC lake. Shallow water and ice are not in it.',
  },
  {
    title: 'Surf at a beach',
    equations: [R`H_b = 0.39\,g^{1/5}\left(T\,H^2\cos\theta\right)^{2/5}`],
    terms: [
      { symbol: 'H_b', meaning: 'Height where the waves first break (m), for each group of waves, then put together' },
      { symbol: R`\theta`, meaning: 'Angle between the waves and the way the beach faces' },
    ],
    note: 'A longer period makes the same height break bigger. A rough guide: sandbars, reefs and the tide change it from there, and it has not been checked at these beaches.',
  },
  {
    title: 'Moving waves on the map',
    equations: [R`L = \dfrac{g\,T^2}{2\pi}`],
    terms: [{ symbol: 'L', meaning: 'Distance between crests in deep water (m)' }],
    note: 'Far out, the crests run the way the waves go and come round three times faster than life. Close in, the sea moves at its true pace with its true distance between crests, 4 times as high. Lake waves are too small to see, so they are drawn 8 times as long and 12 times as high.',
  },
];

export const sources: readonly string[] = [
  'Environment and Climate Change Canada, Regional and Global Deterministic Wave Prediction Systems',
  'Météo-France MFWAM, E.U. Copernicus Marine Service, through Open-Meteo',
  'Coastal Engineering Manual, Part II-2, US Army Corps of Engineers: waves made by wind over limited water and time',
  'Komar and Gaughan 1973: height of breaking waves',
  'Buoy readings: Environment and Climate Change Canada and NOAA National Data Buoy Center',
];
