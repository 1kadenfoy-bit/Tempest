// "How it's calculated" for hikes and trips (Kaden, Dec 15 2026, Round 9), as the
// code does it (core/routes/route.ts, day.ts, weather.ts, checks.ts, list.ts). Equations and symbols
// are LaTeX. Change this when the method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Distance and climb',
    when: 'the ground’s height every 10 m along the trail',
    equations: [R`d = \sum \lvert p_{i+1} - p_{i} \rvert`, R`h^{+} = \sum \max(0,\ \bar z_{i+1} - \bar z_{i})`],
    terms: [
      { symbol: 'p_{i}', meaning: 'The points of the mapped trail, 10 m apart; out and back counts the trail twice' },
      { symbol: R`\bar z_{i}`, meaning: 'The ground’s height averaged over 100 m of trail, or 30 m where the ground was scanned in detail, with the trees taken off' },
    ],
  },
  {
    title: 'Moving time, hiking',
    when: 'Tobler’s hiking function, for every 10 m of route',
    equations: [R`v = 6\,e^{-3.5\,\lvert m + 0.05 \rvert}`, R`t = \dfrac{d}{v}`],
    terms: [
      { symbol: 'v', meaning: 'Walking speed (km/h): about 5 on the flat, 6 on a gentle descent, slower on steep ground up or down' },
      { symbol: 'm', meaning: 'The stretch’s slope, rise over run, from the terrain' },
      { symbol: 't, d', meaning: 'Hours and km for the stretch' },
    ],
  },
  {
    title: 'Moving time, ski touring',
    when: 'Munter method',
    equations: [R`t_{\uparrow} = \dfrac{d + h^{+}/100}{4}`, R`t_{\downarrow} = \dfrac{d + h^{-}/100}{10}`],
    terms: [
      { symbol: 'h^{+}, h^{-}', meaning: 'Metres climbed and descended' },
      { symbol: R`4, 10`, meaning: 'Units an hour up and down; a unit is 1 km or 100 m of height' },
    ],
  },
  {
    title: 'Arrival time at a point',
    equations: [R`t_{n} = t_{0} + k \sum_{j \le n} t_{j}`],
    terms: [
      { symbol: 't_{0}', meaning: 'The start time you set' },
      { symbol: 'k', meaning: 'Pace: 1.25 relaxed, 1 moderate, 0.8 fast' },
    ],
  },
  {
    title: 'Weather on the mountain',
    when: 'at your height, at the hour you get there',
    equations: [R`T = T_{\text{forecast}}\bigl(z,\,t\bigr)`, R`T_{\text{feels}} = f\bigl(T,\,V,\,\text{RH}\bigr)`],
    terms: [
      { symbol: 'z, t', meaning: 'The ground’s height at a point of the route, and the time you are there' },
      { symbol: 'T, V', meaning: 'Temperature and wind at that height, from the forecast over the high point, at the forecast step that holds the time' },
      { symbol: 'f', meaning: 'Environment Canada’s wind chill and humidex' },
      { symbol: R`\text{RH}`, meaning: 'The forecast’s humidity' },
    ],
    note: 'The whole route reads one column of forecast, the one over its high point. The chart’s colours show the same numbers for every height and hour. High up says In cloud where cloud covers at least half the sky at that height.',
  },
  {
    title: 'New snow and rain',
    equations: [R`S_{24} = \sum_{t-24\,\text{h}}^{t} P\,s\,r`, R`R = \sum_{\text{walk}} P\,(1 - s)`],
    terms: [
      { symbol: 'S_{24}', meaning: 'New snow on the high point: what falls there in the 24 hours before you reach it' },
      { symbol: 'R', meaning: 'Rain while you walk, each hour at the height you are then' },
      { symbol: 'P', meaning: 'The forecast’s amount of water for the step' },
      { symbol: 's', meaning: 'The part of it that falls as snow at that height, from the wet-bulb temperature there' },
      { symbol: 'r', meaning: 'How deep the snow lies for its water, from the warmest air it falls through (Kuchera)' },
    ],
  },
  {
    title: 'Sun or shade',
    when: 'a place about every 200 m of the route, at the time you are there',
    equations: [R`\text{sun} \iff \alpha(t) > \max_{d}\ \arctan\dfrac{z(d) - z_{0} - \frac{0.87\,d^{2}}{2R}}{d}`],
    terms: [
      { symbol: R`\alpha(t)`, meaning: 'The sun’s height above the horizon at that place and time' },
      { symbol: 'z(d)', meaning: 'The ground’s height, or a building’s, at distance d toward the sun, out to 40 km' },
      { symbol: 'z_{0}, R', meaning: 'Your eyes’ height there, and the Earth’s radius, for its curve' },
    ],
    note: 'Full shade is behind a mountain or a building. Partial shade is in forest, where the map has forest. Clouds are not counted. The UV index is the Sun layer’s, for open ground at your height.',
  },
  {
    title: 'Check first',
    equations: [R`\text{light left} = t_{\text{last light}} - t_{\text{back}}`],
    terms: [
      { symbol: R`t_{\text{last light}}`, meaning: 'The sun is 6° below the horizon at the high point that day. Less than an hour left gets a mark to look at' },
      { symbol: R`\text{gusts}`, meaning: 'The strongest on the walk; marked from 60 km/h' },
      { symbol: R`\text{rain}`, meaning: 'Marked from 2 mm where the forecast has snow lying' },
    ],
    note: 'Avalanche danger and weather alerts are shown as issued. The app does not work them out or change them.',
  },
  {
    title: 'Slope on the graph',
    equations: [R`g = 100\,\dfrac{\lvert\Delta z\rvert}{\Delta x}\ \%`],
    terms: [
      { symbol: R`\Delta z, \Delta x`, meaning: 'Height change and length over 100 m of trail. It is the trail’s steepness, not the mountainside’s' },
    ],
  },
  {
    title: 'Which hikes Find shows',
    equations: [R`\text{closest first} = \min_{i} \lvert p_{i} - c \rvert`],
    terms: [
      { symbol: 'c', meaning: 'The middle of the map' },
      { symbol: 'p_{i}', meaning: 'The points of each hike that touches the map’s view; hikes to a peak, lake or camp come before single trails' },
    ],
    note: 'Length and climb are for the whole trip. A hike whose climb has not been read yet is left out while the climb filter is on.',
  },
  {
    title: 'How exact',
    when: 'trail line ±5–10 m',
    equations: [R`\Delta d \approx \pm 3\,\%,\quad \Delta h^{+} \approx \pm 10\,\%,\quad \Delta t \approx \pm 25\,\%`],
    terms: [
      { symbol: R`\Delta d`, meaning: 'Distance: the mapped line cuts some bends' },
      { symbol: R`\Delta h^{+}`, meaning: 'Climb: heights are averaged along the trail, so small ups and downs are missed' },
      { symbol: R`\Delta t`, meaning: 'Time: people differ, and pace rules are about this far off' },
    ],
  },
  {
    title: 'No trip open',
    equations: [R`\text{nearest peak} \leftarrow \text{pin} \to \text{valley floor}`],
    terms: [
      { symbol: R`\text{peak}`, meaning: 'Straight on uphill from the pin, the first top with a dip of at least 25 m before higher ground (15 m for a named peak), 100 m or more over the lowest ground within 1.5 km, and a climb of at least 5 % for the way there' },
      { symbol: R`\text{valley floor}`, meaning: 'Where water from the pin runs down to: the first stream that drains 3 km² or more and falls no more than 10 % over the next 600 m, or any that drains 10 km², at most 3.5 km away' },
    ],
    note: 'Every layer’s Along the route chart reads this route until a trip is on the map. Distances and arrival times count from the pin, up to the peak one way and down to the valley the other. A pin on the peak or in the valley is that end itself.',
  },
];

export const sources: readonly string[] = [
  'Walking speed: Tobler 1993, Three presentations on geographical analysis and modeling (NCGIA)',
  'Ski touring: Munter, 3×3 Lawinen (2003)',
  'Trails and starts: OpenStreetMap through Protomaps; heights: Mapterhorn terrain',
  'Wind chill and humidex: Environment and Climate Change Canada',
  'New snow: the Kuchera method, as used by NOAA forecasters',
];
