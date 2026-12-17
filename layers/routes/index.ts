// The Routes layer (Dec 12 2026, Kaden's concepts D and E): hikes and tours
// instead of weather, and the one layer of the map alone (it replaced the Map
// layer). The map keeps its own colours, and the sheet's lower part is the
// route card (app/routes) instead of the time bar: a search of every listed
// trail, filters, the trails in view, and a pencil to draw a route. Picking or
// drawing one shows its distance, climb, time, an elevation graph with arrival
// times at the key points, the start time and the pace.
//
// Every other slot is the plainest one. Trails come from
// the base map (OpenStreetMap through Protomaps) and heights from the map's
// terrain (Mapterhorn); both are credited already.
import type { Card, LayerSlots, Readout, WindowSummary } from '../contract';
import { method, sources } from './method';

export const id = 'routes';
export const title = 'Routes';

export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend';
  el.setAttribute('aria-label', 'Trails and routes, no weather');
  return el;
}

export const readout = (): Readout => ({ value: '' });
export const summary = (): WindowSummary => ({ kind: 'whole', lines: [], label: '' });
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
}

/** One plain line in the pulled-up sheet: where the trails and heights come from, and how times are worked out. */
export function details(): Card[] {
  return [{
    kind: 'status', icon: 'info', text: 'Heights every 20 m · trail line ±5–10 m',
    note: 'So distance is good to about ±3 %, climb ±10 % and times ±25 %.',
  }];
}

export const settingsNote = 'The Routes layer has no settings of its own. The pace and start time are on the route card.';

export const routes: LayerSlots = {
  id,
  title,
  swatches: [],
  pinNeeds: [],
  saveNeeds: [],
  mapOnly: true,
  ownCard: true,
  chartLabel: 'No chart: the Routes layer shows trails and routes.',
  legend,
  readout,
  summary,
  drawChart: (ctx, w, h) => drawChart(ctx, w, h),
  details,
  inView: () => null,
  footer: () => [],
  settings: [],
  settingsNote,
  method,
  methodSources: sources,
};
