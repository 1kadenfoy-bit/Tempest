// The temperature layer (v8 18-Temp, 19-TempHome): air temperature 2 m above
// the terrain, corrected from the model's pressure levels (TopoSCALE). Fills
// the template's slots; asks for data by variable name only.
import tokens from '../../design/tokens.json';
import { rampColor } from '../../core/color/ramp';
import { windAtPin } from '../../core/wind/at-pin';
import { dewPoint } from '../../core/temperature/feels-like';
import { feelsValue, type FeelsInput } from '../../core/temperature/feels/models';
import { meanRadiant } from '../../core/temperature/feels/radiant';
import { sunElevation } from '../../core/time/sun';
import { feelsModelOf } from './feels';
import { freezingLevels, terrainTemperatures } from '../../core/temperature/profile';
import { isDaylight } from '../../core/time/sun';
import { formatDegrees, formatElevation, formatSpan, formatTemp, formatTempNumber, formatTimeRange, unitLabel } from '../../core/units/format';
import { PROFILE_RH_VARIABLES, PROFILE_VARIABLES, WIND_LEVEL_VARIABLES, type PointSeries, type VariableName } from '../../core/vocabulary';
import type { Bars, Fact, Hero, LayerSlots, PinData, WindowSummary } from '../contract';
import { timeBins } from '../../core/time/bins';
import { TEMP_RANGE, temperatureGradient, temperatureRamp } from './fill';
import { settings, settingsNote, temperatureDetails, temperatureInView, type PinValues as TempPinValues } from './details';
import { method, sources } from './method';
import { stepAt, tempAt, type RouteInUse } from '../../core/routes/weather';
import { spread, stretches } from '../../core/routes/along';
import type { AlongChart } from '../contract';

export { temperatureRenderStyle } from './fill';

/** The 2 m air and humidity, and the wind by height: the feels-like uses the wind at the pin's own height. */
const FEELS_NEEDS: VariableName[] = ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', ...WIND_LEVEL_VARIABLES, 'wind_direction_10m'];

/** Per-step values at the pin: temperature at its ground height, and feels-like by the picked model. */
type PinValues = TempPinValues;

const memo = new WeakMap<PointSeries, Map<string, PinValues>>();
const skyIds = new WeakMap<object, number>();
let skyCount = 0;
const skyId = (sky: PinData['sky']) => { if (!sky) return 0; let id = skyIds.get(sky); if (!id) { id = ++skyCount; skyIds.set(sky, id); } return id; };

/** The radiant temperature at a step from the pin's sunshine and cloud, or null where they are not known. */
function radiantAt(pin: PinData, t: number, rh: number, time: Date, lat: number, lon: number): number | null {
  const sky = pin.sky;
  if (!sky || !Number.isFinite(t) || !Number.isFinite(rh)) return null;
  const k = sky.times.findIndex((x) => x.getTime() === time.getTime());
  if (k < 0) return null;
  const sw = sky.shortwave[k]!, cloud = sky.cloud[k]!;
  if (!Number.isFinite(sw) || !Number.isFinite(cloud)) return null;
  // The sunshine is the hour before the step: the sun's height half an hour earlier.
  return meanRadiant({ t, rh, shortwave: sw, cloud, sunElevation: sunElevation(new Date(time.getTime() - 1_800_000), lat, lon) });
}

/** The temperature and the feels-like at the pin's height, step by step; null until the series and the height are in. */
export function pinValues(pin: PinData, settings: Record<string, string | boolean> = {}): PinValues | null {
  const s = pin.series;
  if (!s || pin.elevation === null) return null;
  const z = Math.max(0, pin.elevation);
  const model = feelsModelOf(settings);
  const key = `${z}|${model}|${model === 'simple' ? 0 : skyId(pin.sky)}|${JSON.stringify(pin.ground === null ? 'coming' : pin.ground ?? {})}`;
  let byKey = memo.get(s);
  if (!byKey) { byKey = new Map(); memo.set(s, byKey); }
  const hit = byKey.get(key);
  if (hit) return hit;
  // A model without height data (ECMWF IFS, picked by hand; Dec 5): its own 2 m temperature, with no terrain detail.
  const plain = s.values.geopotential_height_850hPa === undefined;
  const temp = plain ? s.times.map((_, i) => s.values.temperature_2m?.[i] ?? NaN) : terrainTemperatures(s, z);
  // The wind at the pin's height waits for the models' ground, and the feels-like with it.
  const waiting = pin.ground === null && !plain;
  const winds = waiting ? [] : windAtPin(s, pin.elevation, pin.ground ?? undefined).speed;
  const feels: number[] = [];
  const inputs: (FeelsInput | null)[] = [];
  temp.forEach((t, i) => {
    const t2 = s.values.temperature_2m?.[i] ?? NaN;
    const rh = s.values.relative_humidity_2m?.[i] ?? NaN;
    // An area saved without the wind by height: the model's own 10 m wind.
    const wind = Number.isFinite(winds[i]) ? winds[i]! : s.values.wind_speed_10m?.[i] ?? NaN;
    if (waiting || !Number.isFinite(t) || !Number.isFinite(wind)) { feels.push(NaN); inputs.push(null); return; }
    // Dew point from the model's 2 m air; the wind at the pin's height, as the wind layer shows it. The humidity is the model's own 2 m value.
    const x: FeelsInput = {
      t, wind, rh: Number.isFinite(rh) ? rh : 50,
      tr: model === 'simple' ? null : radiantAt(pin, t, rh, s.times[i]!, s.lat, s.lon),
      dew: Number.isFinite(t2) && Number.isFinite(rh) ? dewPoint(t2, rh) : -99,
    };
    inputs.push(x);
    feels.push(feelsValue(model, x));
  });
  const v = { times: s.times, temp, feels, inputs, model, freezing: freezingLevels(s) };
  byKey.set(key, v);
  return v;
}

function inWindow(v: PinValues, start: Date, end: Date) {
  const idx: number[] = [];
  v.times.forEach((t, i) => { if (t >= start && t <= end && Number.isFinite(v.temp[i])) idx.push(i); });
  return idx;
}

function summary(pin: PinData, start: Date, _cursor: Date, end: Date): WindowSummary {
  const v = pinValues(pin);
  if (!v) return { kind: 'whole', lines: ['…'], label: '' };
  const idx = inWindow(v, start, end);
  if (!idx.length) return { kind: 'whole', lines: ['–'], label: 'Outside the model’s hours' };
  const temps = idx.map((i) => v.temp[i]!);
  const hi = Math.max(...temps);
  const lo = Math.min(...temps);
  return {
    kind: 'whole',
    lines: [`High ${formatDegrees(hi)} · Low ${formatDegrees(lo)}`],
    // The span the numbers really cover, inside the model's hours.
    label: formatTimeRange(v.times[idx[0]!]!, v.times[idx[idx.length - 1]!]!),
  };
}

/** A colour token as the page has it (the theme in use), or the token's dark value where the page has none. */
function cssVar(ctx: CanvasRenderingContext2D, name: '--ink' | '--ink-2' | '--card', fallback: string = tokens.color[name.slice(2) as 'ink' | 'ink-2' | 'card'].dark): string {
  return getComputedStyle(ctx.canvas).getPropertyValue(name).trim() || fallback;
}

/**
 * Air temperature as a thick line coloured by value; feels-like as a thin
 * line, the gap shaded blue when it feels colder and warm when it feels
 * warmer; a 0° guide; lighter bands for daylight. The "Feels" label stays
 * inside the chart.
 */
function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, pin: PinData, start: Date, end: Date, settings: Record<string, string | boolean> = {}): void {
  ctx.clearRect(0, 0, w, h);
  const v = pinValues(pin, settings);
  if (!v || !pin.series) return;
  const span = end.getTime() - start.getTime();
  const x = (t: Date) => ((t.getTime() - start.getTime()) / span) * w;
  const ink2 = cssVar(ctx, '--ink-2');
  const ramp = temperatureRamp();
  const rgba = (c: number, a: number) => { const [r, g, b] = rampColor(ramp, c); return `rgba(${r},${g},${b},${a})`; };

  // Daylight bands, every 10 minutes across the window.
  ctx.fillStyle = cssVar(ctx, '--card', 'transparent');
  const stepMs = 10 * 60_000;
  let bandStart: number | null = null;
  for (let t = start.getTime(); t <= end.getTime() + stepMs; t += stepMs) {
    const day = t <= end.getTime() && isDaylight(new Date(t), pin.series.lat, pin.series.lon);
    if (day && bandStart === null) bandStart = t;
    if (!day && bandStart !== null) {
      ctx.fillRect(x(new Date(bandStart)), 0, x(new Date(t)) - x(new Date(bandStart)), h);
      bandStart = null;
    }
  }

  // Include the steps just outside the window, so the lines reach the edges.
  const idx: number[] = [];
  v.times.forEach((t, i) => {
    if (!Number.isFinite(v.temp[i])) return;
    const prevIn = v.times[i + 1] && v.times[i + 1]! >= start;
    const nextIn = v.times[i - 1] && v.times[i - 1]! <= end;
    if ((t >= start && t <= end) || (t < start && prevIn) || (t > end && nextIn)) idx.push(i);
  });
  if (!idx.length) return;
  const all = idx.flatMap((i) => [v.temp[i]!, Number.isFinite(v.feels[i]) ? v.feels[i]! : v.temp[i]!]);
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  // Show the 0° guide when it is near the values.
  if (lo > 0 && lo < 6) lo = 0;
  if (hi < 0 && hi > -6) hi = 0;
  if (hi - lo < 6) { const mid = (hi + lo) / 2; hi = mid + 3; lo = mid - 3; }
  const top = 6, bottom = h - 4;
  const y = (c: number) => bottom - ((c - lo) / (hi - lo)) * (bottom - top);

  // The gap between air and feels-like.
  for (let n = 1; n < idx.length; n++) {
    const a = idx[n - 1]!, b = idx[n]!;
    const fa = v.feels[a]!, fb = v.feels[b]!;
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    const colder = (fa + fb) / 2 < (v.temp[a]! + v.temp[b]!) / 2;
    ctx.fillStyle = colder ? rgba(-12, 0.28) : rgba(16, 0.28);
    ctx.beginPath();
    ctx.moveTo(x(v.times[a]!), y(v.temp[a]!));
    ctx.lineTo(x(v.times[b]!), y(v.temp[b]!));
    ctx.lineTo(x(v.times[b]!), y(fb));
    ctx.lineTo(x(v.times[a]!), y(fa));
    ctx.closePath();
    ctx.fill();
  }

  // 0° guide
  if (lo <= 0 && hi >= 0) {
    ctx.strokeStyle = ink2;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y(0)) + 0.5);
    ctx.lineTo(w, Math.round(y(0)) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink2;
    ctx.font = '400 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = y(0) < 14 ? 'top' : 'bottom';
    ctx.fillText(formatDegrees(0, false), w - 4, y(0) + (y(0) < 14 ? 2 : -2));
  }

  // Feels-like: thin line
  ctx.strokeStyle = ink2;
  ctx.lineWidth = 1;
  ctx.beginPath();
  let started = false;
  for (const i of idx) {
    const f = v.feels[i]!;
    if (!Number.isFinite(f)) { started = false; continue; }
    if (started) ctx.lineTo(x(v.times[i]!), y(f)); else ctx.moveTo(x(v.times[i]!), y(f));
    started = true;
  }
  ctx.stroke();

  // Air temperature: thick line coloured by value
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let n = 1; n < idx.length; n++) {
    const a = idx[n - 1]!, b = idx[n]!;
    ctx.strokeStyle = rgba((v.temp[a]! + v.temp[b]!) / 2, 1);
    ctx.beginPath();
    ctx.moveTo(x(v.times[a]!), y(v.temp[a]!));
    ctx.lineTo(x(v.times[b]!), y(v.temp[b]!));
    ctx.stroke();
  }

  // "Feels" label, inside the chart, by the thin line near the right edge.
  const last = [...idx].reverse().find((i) => x(v.times[i]!) <= w - 8 && Number.isFinite(v.feels[i]));
  if (last !== undefined && Math.abs(v.feels[last]! - v.temp[last]!) >= 0.5) {
    const fy = y(v.feels[last]!);
    const below = v.feels[last]! < v.temp[last]!;
    ctx.fillStyle = ink2;
    ctx.font = '400 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = below ? 'top' : 'bottom';
    ctx.fillText('Feels', w - 4, Math.min(h - 2, Math.max(12, fy + (below ? 3 : -3))));
  }
}

/** "rgb(…)" for a temperature, from the layer's ramp. */
export function color(c: number): string {
  const [r, g, b] = rampColor(temperatureRamp(), c);
  return `rgb(${r},${g},${b})`;
}

/**
 * The card's bars (Round 5): each bar runs from the lowest to the highest
 * hour in it, coloured from the ramp, with a white tick and the number for
 * the average.
 */
function bars(pin: PinData, start: Date, end: Date, binHours: number): Bars | null {
  const v = pinValues(pin);
  if (!v) return null;
  const bins = timeBins(v.times, start, end, binHours).map((b) => {
    const edge = b.idx.length && b.idx[0]! > 0 && v.times[b.idx[0]! - 1]!.getTime() === b.start.getTime() ? [b.idx[0]! - 1] : [];
    const t = [...edge, ...b.idx].map((i) => v.temp[i]!).filter(Number.isFinite);
    if (!t.length) return { start: b.start, end: b.end, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
    const lo = Math.min(...t), hi = Math.max(...t), avg = t.reduce((a, x) => a + x, 0) / t.length;
    return { start: b.start, end: b.end, lo, hi, avg, label: formatDegrees(avg, false), colorLo: color(lo), colorHi: color(hi) };
  }).filter((b) => Number.isFinite(b.lo));
  if (!bins.length) return null;
  let lo = Math.min(...bins.map((b) => b.lo)), hi = Math.max(...bins.map((b) => b.hi));
  if (lo > 0 && lo < 6) lo = 0;
  if (hi < 0 && hi > -6) hi = 0;
  if (hi - lo < 6) { const m = (hi + lo) / 2; hi = m + 3; lo = m - 3; }
  return { bins, min: lo - 1, max: hi + 1, guide: 0, caption: `Each bar: ${formatSpan(binHours)}, low to high · white tick = average` };
}

/** Beside the big number: the next 24 hours' high and low, and the freezing level now. */
function facts(pin: PinData, i: number): Fact[] {
  const v = pinValues(pin);
  if (!v || i < 0) return [];
  const t0 = v.times[i]!.getTime();
  const next = v.temp.filter((t, k) => Number.isFinite(t) && v.times[k]!.getTime() > t0 && v.times[k]!.getTime() <= t0 + 24 * 3_600_000);
  const fl = v.freezing[i];
  return [
    { label: 'Next 24 h', value: next.length ? `${formatDegrees(Math.max(...next), false)} / ${formatDegrees(Math.min(...next), false)}` : '–' },
    { label: 'Freezing level', value: fl !== null && fl !== undefined && Number.isFinite(fl) ? formatElevation(Math.max(0, Math.round(fl / 50) * 50)) : '–' },
  ];
}

/** The card's big number: the temperature, and the picked model's feels-like under it (none where the model does not reach). */
function hero(pin: PinData, i: number, settings: Record<string, string | boolean>): Hero | null {
  const v = pinValues(pin, settings);
  const t = v?.temp[i];
  if (!v || t === undefined || !Number.isFinite(t)) return null;
  const f = v.feels[i]!;
  return { value: formatTempNumber(t), unit: unitLabel('temp'), chip: Number.isFinite(f) ? { text: `Feels like ${formatDegrees(f, false)}`, color: color(f) } : undefined };
}

function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-scale';
  const unit = doc.createElement('span');
  unit.className = 'legend-unit';
  unit.textContent = unitLabel('temp');
  const scale = doc.createElement('span');
  scale.className = 'legend-track';
  const bar = doc.createElement('span');
  bar.className = 'legend-bar legend-bar-wide';
  bar.style.background = temperatureGradient();
  const ticks = doc.createElement('span');
  ticks.className = 'legend-ticks';
  const [min, max] = TEMP_RANGE;
  for (const v of [-20, -10, 0, 10, 20]) {
    const t = doc.createElement('span');
    t.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`);
    t.textContent = v === 20 ? formatTemp(v) : formatTempNumber(v);
    ticks.append(t);
  }
  scale.append(bar, ticks);
  el.append(unit, scale);
  return el;
}

function weekDay(pin: PinData, dayStart: Date, dayEnd: Date): string | null {
  const v = pinValues(pin);
  if (!v) return null;
  const temps = v.times.flatMap((t, i) => (t >= dayStart && t < dayEnd && Number.isFinite(v.temp[i]) ? [v.temp[i]!] : []));
  // A high and low from part of a day would mislead: half a day at least.
  if (temps.length < 12) return null;
  return `${formatDegrees(Math.max(...temps), false)} ${formatDegrees(Math.min(...temps), false)}`;
}

/** Along the route (Round 9): the air at each point's height when the walker gets there, coldest to warmest per stretch. */
function along(pin: PinData, route: RouteInUse): AlongChart | null {
  const s = pin.series;
  if (!s) return null;
  const all = stretches(route).map((x) => {
    const v = spread(x.points.map((p) => { const i = stepAt(s, p.t); return i < 0 ? NaN : tempAt(s, i, p.e); }));
    return { from: x.from, to: x.to, lo: v.lo, hi: v.hi, label: Number.isFinite(v.avg) ? formatDegrees(v.avg, false) : '', color: Number.isFinite(v.avg) ? color(v.avg) : undefined };
  });
  const bars = all.filter((b) => Number.isFinite(b.lo));
  if (!bars.length) return null;
  const lo = Math.min(...bars.map((b) => b.lo)), hi = Math.max(...bars.map((b) => b.hi));
  return {
    value: `${formatDegrees(lo, false)} to ${formatDegrees(hi, false)}`,
    bars,
    caption: 'The temperature when you are there',
  };
}

export const temperature: LayerSlots = {
  id: 'temperature',
  stationReading: 'air',
  title: 'Temperature',
  profile: true,
  ownWater: true,
  swatches: [temperatureGradient()],
  pinNeeds: [...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES, ...FEELS_NEEDS],
  saveNeeds: [...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES, ...FEELS_NEEDS],
  chartLabel: 'Temperature at the pin across the window, with feels-like. Drag to move through time.',
  legend,
  scale: () => ({ bars: [temperatureGradient()], low: formatDegrees(TEMP_RANGE[0], false), high: formatTemp(TEMP_RANGE[1]) }),
  readout(pin, i, settings) {
    const v = pinValues(pin, settings);
    if (!v) return { value: '…' };
    const t = v.temp[i];
    if (t === undefined || !Number.isFinite(t)) return { value: '–' };
    const f = v.feels[i]!;
    const fl = v.freezing[i];
    return {
      value: formatTemp(t),
      short: formatDegrees(t, false),
      note: Number.isFinite(f) ? `feels ${formatTempNumber(f)}` : undefined,
      extra: fl !== null && fl !== undefined ? `${formatTemp(0)} at ${formatElevation(Math.max(0, Math.round(fl / 10) * 10))}` : undefined,
      color: color(t),
    };
  },
  tag: ({ value: t }) => ({ text: formatDegrees(t, false), color: color(t) }),
  summary,
  drawChart,
  bars,
  along: (pin, route) => along(pin, route),
  hero,
  facts,
  weekDay,
  details: (ctx) => temperatureDetails(pinValues(ctx.pin, ctx.settings), ctx),
  inView: (view) => temperatureInView(view),
  footer: () => ['Corrected to terrain from pressure levels'],
  settings,
  settingsNote,
  method,
  methodSources: sources,
};
