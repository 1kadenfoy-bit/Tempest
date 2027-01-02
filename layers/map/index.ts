// The plain map (Kaden, Dec 24 2026: "add a map layer … like turning off the
// weather layers"): the ground in its own colours with its trails and names, and
// no weather over it. Its card is the pin's place and height, with the
// way to Find and Trips (Kaden, Dec 25 2026). The ground's light still follows the app's one time.
import type { LayerSlots } from '../contract';

export const map: LayerSlots = {
  id: 'map',
  title: 'Map',
  menu: { group: 'overview', place: 1 },
  swatches: [],
  pinNeeds: [],
  saveNeeds: [],
  mapOnly: true,
  stationReading: 'any',
  chartLabel: 'No chart: the map alone, without weather.',
  legend: (doc) => doc.createElement('div'),
  readout: () => ({ value: '' }),
  summary: () => ({ kind: 'whole', lines: [], label: '' }),
  drawChart: (ctx, w, h) => ctx.clearRect(0, 0, w, h),
  details: () => [],
  inView: () => null,
  footer: () => [],
  settings: [],
  settingsNote: 'The map alone has no settings here. What is drawn on it is in Map options, beside the layer’s name.',
};
