// A river gauge's window (Kaden, Dec 26 2026: "the reading locations should be
// added like weather stations"): built as a weather station's is, with what
// the gauge measured, as measured.
import '../stations/stations.css';
import type { FlowReading } from '../../adapters/eccc-hydrometric/flows';
import { HOUR, isState, placeOf, placeWord, type RiverGauge } from '../../core/rivers/gauges';
import { placeColour, UNKNOWN } from '../../core/rivers/colours';
import { distanceKm } from '../../core/stations/stations';
import { timeBins } from '../../core/time/bins';
import { flowUnit, formatAgo, formatArea, formatChange, formatCursorTime, formatDistance, formatFlow, formatFlowNumber, formatWaterNumber, formatWaterSigned, unitLabel } from '../../core/units/format';
import type { Bin } from '../../layers/contract';
import { rivers } from '../../layers/rivers';
import { drawBars } from '../shell/bars';
import { axis } from '../shell/cards-grid';
import { canvasBox, el } from '../shell/dom';
import { howButton } from '../shell/method';

const DAY = 24 * HOUR, HOURS = 48, BIN_HOURS = 3, CHART_PX = 84;
/** A reading older than this is said in the warning colour. */
export const STALE_GAUGE = 6 * HOUR;
/** The reading a day before the newest may be this far off the hour. */
const NEAR_A_DAY = 1.5 * HOUR;

function fact(label: string, value: string): HTMLElement {
  const f = el('div', 'fact');
  f.append(el('span', 'fact-label', label), el('span', 'fact-value', value));
  return f;
}
function group(title: string, ...children: HTMLElement[]): HTMLElement {
  const g = el('div', 'group');
  g.append(el('span', 'group-title', title), ...children);
  return g;
}

export interface GaugeWindow { body: HTMLElement; setReadings(list: readonly FlowReading[], whole: boolean): void; setFailed(): void }

export function gaugeWindow(g: RiverGauge, pin: { lat: number; lon: number } | null, now: Date, onForecast: () => void): GaugeWindow {
  const us = isState(g.prov);
  const body = el('div', 'panel-groups station-panel'), top = el('div', 'fact-grid');
  if (g.area) top.append(fact('Drains', formatArea(g.area)));
  if (pin) top.append(fact('From the pin', formatDistance(distanceKm(pin, g))));
  const latest = el('div', 'group station-latest'), charts = el('div', 'station-charts'), status = el('p', 'panel-note station-chart-status', `Loading the past ${HOURS} hours…`);
  const past = group(`Past ${HOURS} h, as measured`, status, charts);
  const note = el('p', 'panel-note station-source', `Gauge ${g.id}. ${us ? 'US Geological Survey' : 'Water Survey of Canada, Environment and Climate Change Canada'}. Live readings, not yet checked. Levels are metres on the gauge’s own zero. `), link = el('a', 'station-link', 'Source');
  link.href = us ? `https://waterdata.usgs.gov/monitoring-location/USGS-${encodeURIComponent(g.id)}/` : `https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=${encodeURIComponent(g.id)}`; link.target = '_blank'; link.rel = 'noopener noreferrer';
  note.append(link);
  const show = el('button', 'link-button', g.fc ? 'See its forecast on the card' : 'See it on the card');
  show.type = 'button';
  show.addEventListener('click', onForecast);
  body.append(...(top.childElementCount ? [top] : []), latest, show, past, note, howButton({ title: rivers.title, method: rivers.method, methodSources: rivers.methodSources }));
  body.dataset.series = 'loading';

  function setReadings(list: readonly FlowReading[], whole: boolean): void {
    latest.replaceChildren(el('span', 'group-title', 'Latest measured'));
    const last = list.at(-1);
    if (!last) { latest.append(el('p', 'panel-note', whole ? 'No recent readings from this gauge.' : 'Reading the gauge…')); if (whole) { status.textContent = 'Nothing to draw.'; body.dataset.series = 'ready'; } return; }
    const when = el('p', 'panel-note station-when', `${formatCursorTime(new Date(last.t))} · ${formatAgo(new Date(last.t), now)}`);
    if (now.getTime() - last.t > STALE_GAUGE) when.dataset.stale = 'true';
    const values = el('div', 'fact-grid station-values'), before = list.filter((r) => Math.abs(r.t - (last.t - DAY)) <= NEAR_A_DAY).sort((a, b) => Math.abs(a.t - last.t + DAY) - Math.abs(b.t - last.t + DAY))[0], metres = unitLabel('elevation');
    if (last.level !== null) values.append(fact('Level', `${formatWaterNumber(last.level, 2)} ${metres}`));
    if (last.flow !== null) values.append(fact('Flow', formatFlow(last.flow)));
    if (g.rate && last.level !== null && last.level > g.rate[2]!) values.append(fact('Depth', `~${formatWaterNumber(last.level - g.rate[2]!)} ${metres}`));
    if (last.level !== null && before?.level != null) values.append(fact('Past 24 h', `${formatWaterSigned(last.level - before.level, 2)} ${metres}`));
    if (last.flow && before?.flow) values.append(fact('Flow, 24 h', formatChange((last.flow / before.flow - 1) * 100)));
    if (g.pct && last.flow !== null) values.append(fact('For this river', placeWord(placeOf(g.pct, last.flow))));
    latest.append(when, values);
    if (!whole) return;

    const end = new Date(Math.ceil(last.t / (BIN_HOURS * HOUR)) * BIN_HOURS * HOUR), start = new Date(end.getTime() - HOURS * HOUR);
    const chart = (key: 'level' | 'flow', title: string, unit: string, say: (v: number) => string) => {
      const known = list.filter((r) => r[key] !== null && r.t >= start.getTime());
      if (known.length < 2) return;
      const lowest = Math.min(...known.map((r) => r[key]!)), floor = key === 'flow' ? 0 : Math.min(g.rate?.[2] ?? Infinity, lowest - 0.3);
      const bins = timeBins([], start, end, BIN_HOURS).flatMap((b): Bin[] => {
        const inside = known.filter((r) => r.t >= b.start.getTime() && r.t < b.end.getTime());
        if (!inside.length) return [];
        const mean = inside.reduce((s, r) => s + r[key]!, 0) / inside.length, flows = inside.filter((r) => r.flow !== null), q = flows.reduce((s, r) => s + r.flow!, 0) / flows.length;
        const color = g.pct && Number.isFinite(q) ? placeColour(placeOf(g.pct, q)) : UNKNOWN;
        return [{ start: b.start, end: b.end, lo: floor, hi: mean, label: say(mean), colorLo: color, colorHi: color }];
      });
      const block = el('div', 'station-chart-block'), head = el('div', 'station-chart-head'), first = new Date(start.getTime() - 1);
      block.dataset.chart = key;
      head.append(el('span', 'card-title', title), el('span', 'station-chart-note', `${unit} · average of ${BIN_HOURS} h`));
      block.append(head, canvasBox('card-canvas station-chart', CHART_PX, (ctx, w, h) => drawBars(ctx, w, h, { bins, min: floor, max: floor + (Math.max(...bins.map((b) => b.hi)) - floor) * 1.05 }, start, end, first, start)), axis(start, end, 0, 0, true));
      charts.append(block);
    };
    charts.replaceChildren();
    chart('level', 'Level', metres, (v) => formatWaterNumber(v));
    chart('flow', 'Flow', flowUnit(), formatFlowNumber);
    if (charts.childElementCount) status.remove(); else status.textContent = `No readings in the past ${HOURS} hours.`;
    body.dataset.series = 'ready';
  }
  return { body, setReadings, setFailed() { status.textContent = `Could not reach the ${us ? 'US Geological Survey' : 'Water Survey of Canada'} just now.`; body.dataset.series = 'failed'; } };
}
