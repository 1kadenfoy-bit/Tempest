// The Map layer (Interface rule 33, Dec 3): the map alone, in its own colours
// (Terrain or Satellite, as the map panel says), with no weather. Choosing it
// is how the weather is switched off; under every other condition layer the
// map is grey (Maps rule 24).
//
// There is no v8 design for it: every slot is the plainest version of the
// shell's existing parts. The pin shows place · elevation (no value), the
// time bar has no chart but still moves the time for the sun and the night,
// and nothing is summarised. The layer names no source: the top bar says
// where the map comes from.
import type { Card, LayerSlots, Readout, WindowSummary } from '../contract';

export const id = 'map';
export const title = 'Map';

/** No colours of its own to explain: an empty legend row. */
export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend';
  el.setAttribute('aria-label', 'The map only, no weather');
  return el;
}

/** The pin shows place · elevation: no value between them (Interface rule 9). */
export const readout = (): Readout => ({ value: '' });

/** Nothing to sum up over the window. */
export const summary = (): WindowSummary => ({ kind: 'whole', lines: [], label: '' });

/** No chart: the frame stays (the needle, now line and axis) so the time can still be dragged. */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
}

/** One plain line in the pulled-up sheet. */
export function details(): Card[] {
  return [{ kind: 'status', icon: 'info', text: 'The map only, with no weather', note: 'Choose another condition layer to see the weather. Terrain or Satellite, the overlays and day/night sync are in the map panel.' }];
}

export const settingsNote = 'The Map layer has no settings of its own. Terrain or Satellite, the overlays and day/night sync are in the map panel (the layers button on the map). The time bar sets the time for the sun and the night when day/night sync is on.';

export const map: LayerSlots = {
  id,
  title,
  swatches: [],
  pinNeeds: [],
  saveNeeds: [],
  mapOnly: true,
  chartLabel: 'No chart: the Map layer shows the map only. Drag to move the time for the sun and the night.',
  legend,
  readout,
  summary,
  drawChart: (ctx, w, h) => drawChart(ctx, w, h),
  details,
  inView: () => null,
  footer: () => [],
  settings: [],
  settingsNote,
};
