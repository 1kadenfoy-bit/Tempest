// The station panel: what one weather station measured, as measured. Built
// from the grow panel and fact tiles; its charts are the layers' own bar
// charts (Kaden, Dec 15 2026, Round 9 board "Weather station"). Values are
// the station's readings, never smoothed; an empty stretch has no bar.
import type { Station, StationObservation } from '../../core/stations/stations';
import { distanceKm, hasValues, isStale, timeline } from '../../core/stations/stations';
import { compass } from '../../core/wind/wind';
import {
  formatAgo, formatCm, formatCmNumber, formatCursorTime, formatDegrees, formatDistance, formatDistanceNumber, formatElevation, formatMm, formatSpeed,
  formatMmNumber, formatPercent, formatTemp, formatWaterNumber, unitLabel,
} from '../../core/units/format';
import { timeBins } from '../../core/time/bins';
import { rampColor } from '../../core/color/ramp';
import { precipColour } from '../../core/precip/colours';
import { PRECIP_CUTOFF } from '../../core/precip/type';
import type { Bars, Bin } from '../../layers/contract';
import { temperatureRamp } from '../../layers/temperature/fill';
import { windRamp } from '../../layers/wind/fill';
import { canvasBox, css, el } from '../shell/dom';
import { drawBars } from '../shell/bars';
import { axis } from '../shell/cards-grid';
import { howButton } from '../shell/method';
import { STATION_METHOD } from './method';

const H = 3_600_000;
export const CHART_HOURS = 48;

function fact(label: string, value: string, warn = false): HTMLElement {
  const f = el('div', 'fact');
  f.append(el('span', 'fact-label', label), el('span', 'fact-value', value));
  if (warn) f.dataset.stale = 'true';
  return f;
}

function group(title: string, ...children: HTMLElement[]): HTMLElement {
  const g = el('div', 'group');
  g.append(el('span', 'group-title', title), ...children);
  return g;
}

/** The current values the station measured, as tiles; only what it measures. */
export function valueTiles(o: StationObservation): HTMLElement {
  const grid = el('div', 'fact-grid station-values');
  if (o.airTemp !== null) grid.append(fact('Air', formatTemp(o.airTemp)));
  if (o.windSpeed !== null || o.windDir !== null) {
    const dir = o.windDir === null || (o.windSpeed !== null && o.windSpeed < 0.5) ? '' : `${compass(o.windDir)} `;
    grid.append(fact('Wind', o.windSpeed === null ? `${dir}–` : `${dir}${formatSpeed(o.windSpeed)}`));
  }
  if (o.gust !== null) grid.append(fact('Gust', formatSpeed(o.gust)));
  if (o.precip1h !== null) grid.append(fact('Past hour', formatMm(o.precip1h)));
  if (o.snowDepth !== null) grid.append(fact('Snow depth', formatCm(o.snowDepth)));
  if (o.waterLevel !== null) grid.append(fact('Water level', `${formatWaterNumber(o.waterLevel, 2)} ${unitLabel('elevation')}`));
  if (o.waveHeight !== null) grid.append(fact('Waves', `${formatWaterNumber(o.waveHeight)} ${unitLabel('elevation')}`));
  if (o.wavePeriod !== null) grid.append(fact('Between waves', `${Math.round(o.wavePeriod)} s`));
  if (o.waterTemp !== null) grid.append(fact('Water', formatTemp(o.waterTemp)));
  if (o.humidity !== null) grid.append(fact('Humidity', formatPercent(o.humidity)));
  if (o.visibility !== null) grid.append(fact('Visibility', formatDistance(o.visibility)));
  return grid;
}

export interface PanelInput {
  station: Station;
  latest: StationObservation | null;
  pin: { lat: number; lon: number } | null;
  now: Date;
  /** Words the network asks to be shown with its data (a disclaimer), if any. */
  notice?: string | undefined;
  /** Someone's own station: said at the top. */
  home?: boolean;
}

export interface StationPanel {
  body: HTMLElement;
  /** Fill in the chart (and the newest values, when the series is newer). */
  setSeries(obs: StationObservation[]): void;
  setFailed(publisher: string): void;
}

export function stationPanelBody(p: PanelInput): StationPanel {
  const body = el('div', 'panel-groups station-panel');
  const top = el('div', 'fact-grid');
  if (p.station.elevation !== null) top.append(fact('Elevation', formatElevation(p.station.elevation)));
  if (p.pin) top.append(fact('From the pin', formatDistance(distanceKm(p.pin, p.station))));
  const measured = el('div', 'group station-latest');
  const values = el('div');
  const renderLatest = (o: StationObservation | null) => {
    measured.replaceChildren(el('span', 'group-title', 'Latest measured'));
    values.replaceChildren();
    if (!o) {
      measured.append(el('p', 'panel-note', 'No recent readings from this station.'));
      return;
    }
    const stale = isStale(o, p.now);
    const when = el('p', 'panel-note station-when', `${formatCursorTime(o.time)} · ${formatAgo(o.time, p.now)}`);
    if (stale) when.dataset.stale = 'true';
    measured.append(when);
    values.append(valueTiles(o));
    measured.append(values);
  };
  renderLatest(p.latest);

  const chartGroup = group(`Past ${CHART_HOURS} h, as measured`);
  const status = el('p', 'panel-note station-chart-status', `Loading the past ${CHART_HOURS} hours…`);
  chartGroup.append(status);

  const source = el('p', 'panel-note station-source');
  source.append(document.createTextNode(`${p.station.attribution}. `));
  if (p.notice) source.append(document.createTextNode(`${p.notice} `));
  const link = el('a', 'station-link', 'Source');
  link.href = p.station.link;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  source.append(link);

  if (p.home) body.append(el('p', 'panel-note station-home', 'Someone’s own weather station. Nobody checks where it stands, so trust it less than an official one.'));
  body.append(top, measured, chartGroup, source);
  if (!top.childElementCount) top.remove();
  body.append(howButton(STATION_METHOD));
  body.dataset.series = 'loading';

  return {
    body,
    setSeries(obs) {
      // The 48 hours up to the station's newest reading (the time and age of that reading are shown above).
      const all = timeline(obs);
      const newest = all.length ? Math.max(...all.map((o) => o.time.getTime())) : p.now.getTime();
      const end = new Date(Math.ceil(newest / H) * H);
      const line = all.filter((o) => o.time.getTime() > end.getTime() - CHART_HOURS * H);
      const last = [...line].reverse().find((o) => hasValues(o));
      if (last && (!p.latest || last.time.getTime() > p.latest.time.getTime())) renderLatest(last);
      if (!line.some(hasValues)) {
        status.textContent = `No readings in the past ${CHART_HOURS} hours.`;
      } else {
        status.remove();
        chartGroup.append(stationCharts(line, new Date(end.getTime() - CHART_HOURS * H), end));
      }
      body.dataset.series = 'ready';
    },
    setFailed(publisher) {
      status.textContent = `Could not reach ${publisher} just now.`;
      body.dataset.series = 'failed';
    },
  };
}

/** Each chart's height, the same for all (Kaden, Dec 15 2026, Round 7). */
const CHART_PX = 84;
const BIN_HOURS = 3;

const rgb = ([r, g, b]: readonly number[]) => `rgb(${r},${g},${b})`;

/**
 * The past 48 hours in the layers' own chart style (Kaden, Dec 15 2026,
 * Rounds 6–9): air as the Temperature layer's bars (low to high, tick =
 * average), wind as the Wind layer's (lull to gust, arrows where it blows),
 * the water that fell as the Precipitation layer's. One bar per 3 hours, from
 * the station's own hourly readings; an empty stretch has no bar. Snow depth,
 * humidity and visibility, and the times under every chart: Kaden, Dec 21
 * 2026; no design shows them, so they are drawn as the others are, humidity
 * and visibility in plain ink since no layer has a colour for them.
 */
export function stationCharts(obs: StationObservation[], start: Date, end: Date): HTMLElement {
  const times = obs.map((o) => o.time);
  const bins = timeBins(times, start, end, BIN_HOURS);
  const box = el('div', 'station-charts');
  const chart = (key: string, title: string, note: string, b: Bars) => {
    const g = el('div', 'station-chart-block');
    g.dataset.chart = key;
    const head = el('div', 'station-chart-head');
    head.append(el('span', 'card-title', title), el('span', 'station-chart-note', note));
    // Every bar is measured, so none is drawn as past or bold: the time line sits before the window.
    const before = new Date(start.getTime() - 1);
    g.append(head, canvasBox('card-canvas station-chart', CHART_PX, (ctx, w, h) => drawBars(ctx, w, h, b, start, end, before, start)), axis(start, end, 0, 0, true));
    box.append(g);
  };

  const warmth = (key: string, title: string, of: (o: StationObservation) => number | null) => {
    const temp: Bin[] = bins.flatMap((b) => {
      const t = b.idx.map((i) => of(obs[i]!)).filter((v): v is number => v !== null);
      if (!t.length) return [];
      const lo = Math.min(...t), hi = Math.max(...t), avg = t.reduce((a, x) => a + x, 0) / t.length;
      return [{ start: b.start, end: b.end, lo, hi, avg, label: formatDegrees(avg, false), colorLo: rgb(rampColor(temperatureRamp(), lo)), colorHi: rgb(rampColor(temperatureRamp(), hi)) }];
    });
    if (temp.length) {
      let lo = Math.min(...temp.map((b) => b.lo)), hi = Math.max(...temp.map((b) => b.hi));
      if (hi - lo < 6) { const m = (hi + lo) / 2; hi = m + 3; lo = m - 3; }
      chart(key, title, 'low to high · tick = average', { bins: temp, min: lo - 1, max: hi + 1, guide: 0 });
    }
  };
  warmth('air', 'Air', (o) => o.airTemp);

  const arrows: number[] = [];
  const wind: Bin[] = bins.flatMap((b) => {
    const k = b.idx.filter((i) => obs[i]!.windSpeed !== null || obs[i]!.gust !== null);
    if (!k.length) return [];
    const sp = k.map((i) => obs[i]!.windSpeed).filter((v): v is number => v !== null);
    const top = k.map((i) => obs[i]!.gust ?? obs[i]!.windSpeed).filter((v): v is number => v !== null);
    const lo = sp.length ? Math.min(...sp) : Math.min(...top), hi = Math.max(...top, lo);
    const avg = sp.length ? sp.reduce((a, x) => a + x, 0) / sp.length : NaN;
    let u = 0, v = 0;
    for (const i of k) {
      const o = obs[i]!;
      if (o.windDir === null || o.windSpeed === null) continue;
      const r = (o.windDir * Math.PI) / 180; u += Math.sin(r) * o.windSpeed; v += Math.cos(r) * o.windSpeed;
    }
    arrows.push(!(avg >= 3) || (u === 0 && v === 0) ? NaN : ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360);
    return [{ start: b.start, end: b.end, lo, hi, avg: Number.isFinite(avg) ? avg : undefined, label: Number.isFinite(avg) ? formatSpeed(avg, false) : '', colorLo: rgb(rampColor(windRamp(), lo)), colorHi: rgb(rampColor(windRamp(), hi)) }];
  });
  if (wind.length) chart('wind', 'Wind', `${unitLabel('speed')} · lull to gust · arrows = where it blows`, { bins: wind, min: 0, max: Math.max(20, ...wind.map((b) => b.hi)) * 1.05, arrows });

  const precip: Bin[] = bins.flatMap((b) => {
    const mm = b.idx.map((i) => obs[i]!.precip1h).filter((v): v is number => v !== null);
    if (!mm.length) return [];
    const water = mm.reduce((a, x) => a + x, 0);
    const c = precipColour('rain', water / BIN_HOURS);
    return [{ start: b.start, end: b.end, lo: 0, hi: water < PRECIP_CUTOFF ? 0 : water, label: water < PRECIP_CUTOFF ? '' : formatMmNumber(water), colorLo: c, colorHi: c }];
  });
  if (precip.length) chart('precip', 'Precipitation', `${unitLabel('rain')} of water in ${BIN_HOURS} h`, { bins: precip, min: 0, max: Math.max(BIN_HOURS, ...precip.map((b) => b.hi)) * 1.05 });

  const depths = obs.flatMap((o) => (o.snowDepth === null ? [] : [o.snowDepth]));
  const snow: Bin[] = bins.flatMap((b) => {
    // Each bar is as high as the snow lay at its last reading.
    const cm = b.idx.map((i) => obs[i]!.snowDepth).filter((v): v is number => v !== null).pop();
    return cm === undefined ? [] : [{ start: b.start, end: b.end, lo: 0, hi: Math.max(0, cm), label: cm > 0 ? formatCmNumber(cm) : '', colorLo: precipColour('snow', 1), colorHi: precipColour('snow', 1) }];
  });
  if (snow.length) {
    const change = Math.round(depths[depths.length - 1]! - depths[0]!);
    const since = depths.length < 2 ? '' : change === 0 ? ' · no change' : ` · ${change > 0 ? '+' : '−'}${formatCm(Math.abs(change))}`;
    chart('snow', 'Snow depth', `${unitLabel('snow')} on the ground${since}`, { bins: snow, min: 0, max: Math.max(10, ...snow.map((b) => b.hi)) * 1.05 });
  }

  /** Low-to-high bars in plain ink, for what no layer has a colour ramp for. */
  const plain = (of: (o: StationObservation) => number | null, label: (v: number) => string): Bin[] => bins.flatMap((b) => {
    const v = b.idx.map((i) => of(obs[i]!)).filter((x): x is number => x !== null);
    if (!v.length) return [];
    const avg = v.reduce((a, x) => a + x, 0) / v.length;
    return [{ start: b.start, end: b.end, lo: Math.min(...v), hi: Math.max(...v), avg, label: label(avg), colorLo: css('--ink-3'), colorHi: css('--ink-3') }];
  });
  // Each bar is as high as the highest waves reported in its 3 hours.
  const waves: Bin[] = bins.flatMap((b) => {
    const m = b.idx.map((i) => obs[i]!.waveHeight).filter((v): v is number => v !== null);
    return m.length ? [{ start: b.start, end: b.end, lo: 0, hi: Math.max(...m), label: formatWaterNumber(Math.max(...m)), colorLo: css('--ink-3'), colorHi: css('--ink-3') }] : [];
  });
  if (waves.length) chart('waves', 'Waves', `${unitLabel('elevation')} · the highest in ${BIN_HOURS} h`, { bins: waves, min: 0, max: Math.max(1, ...waves.map((b) => b.hi)) * 1.05 });
  warmth('water', 'Water', (o) => o.waterTemp);
  const level = plain((o) => o.waterLevel, (v) => formatWaterNumber(v));
  if (level.length) chart('level', 'Water level', `${unitLabel('elevation')} above the chart’s zero · low to high`, { bins: level, min: Math.min(0, ...level.map((b) => b.lo)), max: Math.max(1, ...level.map((b) => b.hi)) * 1.05 });
  const humidity = plain((o) => o.humidity, (v) => String(Math.round(v)));
  if (humidity.length) chart('humidity', 'Humidity', '% · low to high · tick = average', { bins: humidity, min: 0, max: 105 });
  const sight = plain((o) => o.visibility, (v) => formatDistanceNumber(v));
  if (sight.length) chart('visibility', 'Visibility', `${unitLabel('distance')} · airports stop counting at ${formatDistanceNumber(10)} to ${formatDistance(24)}`, { bins: sight, min: 0, max: Math.max(10, ...sight.map((b) => b.hi)) * 1.05 });

  return box;
}
