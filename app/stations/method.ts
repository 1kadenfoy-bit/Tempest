// "How it's calculated" for the weather station window, as app/stations/station-panel.ts does it.
import type { MethodPage } from '../shell/method';

const R = String.raw;

export const STATION_METHOD: MethodPage = {
  title: 'Weather station',
  method: [
    {
      title: 'One bar for every 3 hours',
      when: 'from the station’s own readings',
      equations: [R`\text{bar} = \bigl[\min x_{i},\ \max x_{i}\bigr]`, R`\bar x = \dfrac{1}{n}\sum_{i=1}^{n} x_{i}`],
      terms: [
        { symbol: 'x_{i}', meaning: 'The readings in those 3 hours: air, humidity or visibility' },
        { symbol: R`\bar x`, meaning: 'Their average: the number, and the line across the bar' },
      ],
      note: 'Readings are never smoothed or filled in. A stretch with none has no bar.',
    },
    {
      title: 'Wind',
      equations: [R`\text{bar} = \bigl[\min V_{i},\ \max G_{i}\bigr]`, R`\vec V = \sum_{i} V_{i}\,\hat u_{i}`],
      terms: [
        { symbol: 'V_{i}, G_{i}', meaning: 'Wind speed and gust readings; where a station sends no gust, its wind speed' },
        { symbol: R`\hat u_{i}`, meaning: 'The direction of each reading, so the stronger ones count for more in the arrow' },
      ],
      note: 'No arrow under an average of 3 km/h.',
    },
    {
      title: 'Rain and snow',
      equations: [R`P_{3\,\text{h}} = \sum P_{1\,\text{h}}`, R`\Delta D = D_{\text{last}} - D_{\text{first}}`],
      terms: [
        { symbol: R`P_{1\,\text{h}}`, meaning: 'Water measured each hour, melted if it fell as snow' },
        { symbol: 'D', meaning: 'Snow depth. Each bar is the last reading of its 3 hours; the change is over the whole chart' },
      ],
    },
    {
      title: 'Waves, at a buoy',
      equations: [R`H = \overline{H_{\text{highest third}}}`],
      terms: [
        { symbol: 'H', meaning: 'The wave height a buoy reports: the average of the highest third of the waves. Single waves can be nearly twice as high' },
      ],
      note: 'Each bar is the highest height reported in its 3 hours. “Between waves” is the time between the waves that carry the most energy.',
    },
    {
      title: 'Distance from the pin',
      equations: [R`d = 2r \arcsin \sqrt{\sin^{2}\tfrac{\Delta\varphi}{2} + \cos\varphi_{1}\cos\varphi_{2}\sin^{2}\tfrac{\Delta\lambda}{2}}`],
      terms: [
        { symbol: R`\varphi, \lambda`, meaning: 'Latitude and longitude of the pin and the station' },
        { symbol: 'r', meaning: 'The Earth’s radius, 6,371 km. The distance is in a straight line' },
      ],
    },
  ],
  methodSources: ['Readings: the station’s own network, credited in its window'],
};
