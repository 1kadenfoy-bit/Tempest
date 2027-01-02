// The Waves layer (Kaden, Dec 26 2026: "Looks good implement layer"): how
// high the waves are at the pin and on the map, on oceans and lakes, with
// what they are made of. Heights come from the wave models where they reach
// and are worked out from the wind on other lakes and inlets. One switch over
// the map picks all the waves or the swell alone. Reads what the app holds
// (core/waves/state.ts); never sees a provider.
import type { Bars, Bin, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting } from '../contract';
import { timeBins } from '../../core/time/bins';
import { ageText, runAgeHours } from '../../core/time/run-age';
import { compass as compassName } from '../../core/wind/wind';
import { formatDistance, formatDistanceNumber, formatSpeed, formatWaterNumber, unitLabel, unitSystem } from '../../core/units/format';
import { paleWaveColour, waveColour, waveGradient, wavePlace } from '../../core/waves/colours';
import { BEACHES, BIGGEST, heightNear, meanFrom, surfHeight, swellHeight, swellShare, type SeaHour, type Train } from '../../core/waves/sea';
import { waveState } from '../../core/waves/state';
import { method, sources } from './method';

export { wavesDrawField, wavesRenderStyle } from './fill';

const H = 3_600_000;
const settings: Setting[] = [
  { key: 'shown', title: 'Map shows', kind: 'segmented', default: 'all', options: [{ value: 'all', label: 'All' }, { value: 'swell', label: 'Swell' }] },
];

const metres = () => unitLabel('elevation');
const height = (m: number) => formatWaterNumber(m);
/** Small waves need the hundredth: 0.24 m. Feet are small enough without it. */
const fine = (m: number) => (m < 0.005 ? '0' : formatWaterNumber(m, m < 1 && unitSystem() === 'metric' ? 2 : 1));
/** Below this (m) there is nothing to call waves. */
const FLAT = 0.05;
const seconds = (t: number) => `${t < 5 ? t.toFixed(1) : Math.round(t)} s`;
const swellOnly = () => waveState().shown === 'swell';
const cursorTime = () => (waveState().cursor ?? new Date()).getTime();
const mean = (l: readonly number[]) => l.reduce((a, b) => a + b, 0) / l.length;

/** The hour of the forecast at a time: the nearest step, within its reach. */
function hourAt(hours: readonly SeaHour[], t: number): SeaHour | null {
  let best: SeaHour | null = null;
  for (const x of hours) if (Math.abs(x.time - t) <= 1.5 * H && (!best || Math.abs(x.time - t) < Math.abs(best.time - t))) best = x;
  return best;
}
const now = () => hourAt(waveState().hours, cursorTime());
const shownHeight = (s: SeaHour) => (swellOnly() ? swellHeight(s) : s.h);
/** The group whose period and direction speak for what is shown. */
const lead = (s: SeaHour): Pick<Train, 't' | 'from'> => (swellOnly() ? s.trains.find((x) => x.kind !== 'wind') ?? { t: NaN, from: NaN } : s);
const small = () => waveState().water === 'lake';

const WAYS: Record<string, string> = { N: 'north', NE: 'north east', E: 'east', SE: 'south east', S: 'south', SW: 'south west', W: 'west', NW: 'north west' };
const eight = (deg: number) => compassName(Math.round(deg / 45) * 45);
const from = (deg: number) => { const w = WAYS[eight(deg)] ?? ''; return w.charAt(0).toUpperCase() + w.slice(1); };

/** What to say where there are no waves to give, or while they load. */
function nothing(): string {
  const { water, problem, hours } = waveState();
  if (water === 'land') return 'The pin is on land';
  if (water === 'river') return 'Rivers have no wave forecast';
  if (problem) return problem;
  return hours.length ? 'Past the forecast' : '…';
}

// ---- the card

function hero(): Hero | null {
  const s = now(), { water } = waveState();
  if (water === 'land' || water === 'river') return { value: 'No waves', unit: '', chip: { text: nothing(), color: 'var(--ink-3)' } };
  if (!s) return nothing() === '…' ? null : { value: '–', unit: metres(), chip: { text: nothing(), color: 'var(--ink-3)' } };
  const h = shownHeight(s);
  return { value: small() ? fine(h) : height(h), unit: metres(), chip: { text: h < FLAT ? (swellOnly() && s.h >= FLAT ? 'No swell here, only wind waves' : 'Almost flat') : `Biggest about ${small() ? fine(h * BIGGEST) : height(h * BIGGEST)} ${metres()}`, color: waveColour(h * BIGGEST) } };
}

function readout(): Readout {
  const s = now();
  if (!s) return { value: nothing() };
  const h = shownHeight(s), t = lead(s).t;
  return { value: `${small() ? fine(h) : height(h)} ${metres()}`, ...(Number.isFinite(t) ? { note: seconds(t) } : {}), color: waveColour(h) };
}

function facts(): Fact[] {
  const s = now(), { water } = waveState();
  if (water === 'land') return [{ label: 'To see waves', value: 'Put the pin on water' }];
  if (!s) return [];
  const l = lead(s);
  return Number.isFinite(l.t) ? [{ label: 'Period', value: seconds(l.t) }, { label: 'From', value: from(l.from), downwind: l.from }] : [];
}

const inBin = (hours: readonly SeaHour[], a: Date, z: Date) => hours.filter((x) => x.time >= a.getTime() && x.time < z.getTime());
const wayOf = (l: readonly SeaHour[]) => { const w = l.map((s) => ({ from: lead(s).from, weight: shownHeight(s) })).filter((x) => Number.isFinite(x.from)); return w.length ? meanFrom(w) : NaN; };

const NOTHING = { lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
function bars(start: Date, end: Date, binHours: number): Bars | null {
  const { hours } = waveState(), bins = timeBins([], start, end, binHours), each = bins.map((b) => inBin(hours, b.start, b.end));
  if (!each.some((l) => l.length)) return null;
  const parts = !swellOnly() && !each.flat().some((s) => s.made && s.trains.length === 1) && !small();
  // The scale holds still as the time moves: the highest waves of the forecast's days round now.
  const top = Math.max(small() ? 0.4 : 1, ...hours.filter((s) => Math.abs(s.time - (start.getTime() + end.getTime()) / 2) < 72 * H).map(shownHeight));
  return {
    bins: bins.map((b, i): Bin => {
      const l = each[i]!;
      if (!l.length) return { start: b.start, end: b.end, ...NOTHING };
      const h = mean(l.map(shownHeight)), share = mean(l.map(swellShare));
      return {
        start: b.start, end: b.end, lo: 0, hi: h, label: h < FLAT ? '0' : height(h), colorLo: waveColour(h * 0.75), colorHi: waveColour(h),
        ...(parts ? { parts: [{ size: h * share, color: waveColour(h) }, { size: h * (1 - share), color: paleWaveColour(h) }] } : {}),
      };
    }),
    arrows: each.map(wayOf), min: 0, max: top * 1.05,
    ...(parts ? { key: [{ color: waveColour(4), text: 'Swell' }, { color: paleWaveColour(4), text: 'Wind waves' }] } : {}),
    caption: `Each bar: average height over ${binHours} h, ${metres()} · arrows: the way they go`,
  };
}

// ---- card up

const legendOf = () => ({ gradient: waveGradient(), unit: metres(), ticks: [0, 0.5, 2, 4, 8].map((m) => ({ at: wavePlace(m), text: unitSystem() === 'imperial' ? formatWaterNumber(m, 0) : String(m) })) });
const NAMES: Record<Train['kind'], [string, string]> = { swell: ['Swell', 'from storms far away'], second: ['Second swell', 'from storms far away'], wind: ['Wind waves', 'made by the wind here'] };
/** Periods down the side of the chart (s). */
const PERIODS = [4, 6, 8, 10, 12, 14, 16, 18];

function trainsCard(s: SeaHour): Card {
  return {
    kind: 'trains', title: 'The waves out there',
    rows: s.trains.map((x) => ({ name: NAMES[x.kind][0], note: `from ${compassName(x.from)} · ${NAMES[x.kind][1]}`, from: x.from, color: x.kind === 'wind' ? paleWaveColour(s.h) : waveColour(s.h), value: `${height(x.h)} ${metres()}`, sub: seconds(x.t) })),
    ...(s.trains.length > 1 ? { note: `Together ${height(s.h)} ${metres()}, not the sum: crests rarely land on each other.` } : {}),
  };
}

function details(ctx: DetailContext): Card[] {
  const st = waveState(), s = hourAt(st.hours, ctx.cursor.getTime());
  if (st.water === 'land' || st.water === 'river') return [{ kind: 'status', icon: 'info', text: nothing(), note: 'Put the pin on the sea or a lake to see its waves.' }];
  if (!st.hours.length) return [{ kind: 'status', icon: 'info', text: st.problem ?? 'Still loading.' }];
  const binHours = ctx.binHours ?? 3, bins = timeBins([], ctx.start, ctx.end, binHours), times = bins.map((b) => b.start), out: Card[] = [], none = { color: '', text: 'No forecast' };
  const grid = { times, binHours, cursor: ctx.cursor, legend: legendOf() };

  if (s?.made && s.trains.length === 1) out.push({
    kind: 'numbers', title: 'What makes them',
    cells: [
      { label: 'Wind', value: formatSpeed(s.made.wind, false), unit: ` ${unitLabel('speed')}`, note: `from ${compassName(s.from)}` },
      { label: 'For', value: String(s.made.hours), unit: ' h', note: 'up to now' },
      { label: 'Over', value: formatDistanceNumber(s.made.km), unit: ` ${unitLabel('distance')}`, note: 'of open water' },
    ],
  });
  else if (s) out.push(trainsCard(s));

  if (st.places.length) out.push({
    kind: 'height-time', title: 'Down the lake × time', meta: 'tap a cell', ...grid, heights: st.places.map(() => 0), names: st.places.map((p) => p.name).reverse(), pinRow: -1,
    cells: st.places.map((p) => bins.map((b) => { const l = inBin(p.hours, b.start, b.end); if (!l.length) return none; const h = mean(l.map((x) => x.h)); return { color: waveColour(h), text: `${fine(h)} ${metres()}` }; })).reverse(),
    arrows: st.places.map((p) => bins.map((b) => wayOf(inBin(p.hours, b.start, b.end)))).reverse(),
  });
  if (st.open) {
    const ways = [...st.open], most = Math.max(...ways), here = s?.made?.km ?? NaN;
    out.push({
      kind: 'rose', title: 'Water for the wind to cross', meta: `${unitLabel('distance')} each way from the pin`, ways, from: s?.from ?? 0, color: waveColour(1),
      note: `${Number.isFinite(here) ? `The wind now comes over ${formatDistance(here)} of water. ` : ''}The longest way is ${formatDistance(most)}.`,
    });
  }
  if (st.water !== 'lake' && st.water !== 'inlet') {
    const near = s ? PERIODS.reduce((b, t, i) => (Math.abs(t - s.t) < Math.abs(PERIODS[b]! - s.t) ? i : b), 0) : -1;
    out.push({
      kind: 'height-time', title: 'By period × time', meta: 'seconds between crests', ...grid, heights: PERIODS.map(() => 0), names: PERIODS.map((t) => `${t} s`), pinRow: near,
      cells: PERIODS.map((t) => bins.map((b) => { const l = inBin(st.hours, b.start, b.end); if (!l.length) return none; const h = Math.sqrt(mean(l.map((x) => heightNear(x, t) ** 2))); return h < 0.05 ? { color: '', text: 'Almost none' } : { color: waveColour(h), text: `${height(h)} ${metres()}` }; })),
    });
    const beaches = surfCard(bins, grid);
    if (beaches) out.push(beaches);
  }
  return out;
}

/** The surf at the beaches near the pin, with the wind on them. */
function surfCard(bins: { start: Date; end: Date }[], grid: { times: Date[]; binHours: number; cursor: Date }): Card | null {
  const st = waveState();
  if (!st.surf) return null;
  const rows = [...BEACHES].reverse(), w = st.winds.get(Math.round(cursorTime() / H) * H), kmh = w ? Math.hypot(w.u, w.v) : NaN;
  let wind = '';
  if (w) {
    const way = (Math.atan2(-w.u, -w.v) * 180) / Math.PI, on = mean(BEACHES.map((b) => Math.cos(((way - b.faces) * Math.PI) / 180)));
    wind = `Wind ${formatSpeed(kmh)} from ${compassName((way + 360) % 360)}: ${kmh < 8 ? 'light' : on > 0.4 ? 'onshore, messy' : on < -0.4 ? 'offshore, clean' : 'across the beaches'}. `;
  }
  return {
    kind: 'height-time', title: 'Surf at the beaches', meta: `${metres()}, where they break`, times: grid.times, binHours: grid.binHours, cursor: grid.cursor, heights: rows.map(() => 0), names: rows.map((b) => b.name), pinRow: -1,
    cells: rows.map((b) => bins.map((x) => { const l = inBin(st.hours, x.start, x.end); if (!l.length) return { color: '', text: 'No forecast' }; const h = mean(l.map((s) => surfHeight(s, b.faces))); return { color: waveColour(h), text: `${height(h)} ${metres()}`, say: formatWaterNumber(h, 0) }; })),
    note: `${wind}A rough guide from the waves at the pin: sandbars, reefs and the tide change it.`,
  };
}

function legend(doc: Document): HTMLElement {
  const root = doc.createElement('div'), unit = doc.createElement('span'), track = doc.createElement('span'), strip = doc.createElement('span'), ticks = doc.createElement('span');
  root.className = 'legend legend-scale';
  unit.className = 'legend-unit'; unit.textContent = `${swellOnly() ? 'Swell height' : 'Wave height'}, ${metres()}`;
  track.className = 'legend-track'; strip.className = 'legend-bar legend-bar-wide'; ticks.className = 'legend-ticks';
  strip.style.background = waveGradient();
  for (const m of [0, 0.5, 1, 3, 6, 12]) {
    const tick = doc.createElement('span');
    tick.style.setProperty('--at', `${wavePlace(m) * 100}%`);
    tick.textContent = `${unitSystem() === 'imperial' ? formatWaterNumber(m, 0) : m}${m === 12 ? '+' : ''}`;
    ticks.append(tick);
  }
  track.append(strip, ticks);
  root.append(unit, track);
  return root;
}

function footer(): string[] {
  const st = waveState(), age = (d: Date) => ageText(runAgeHours(d, new Date())), what = 'Height is the average of the highest third of the waves.', safe = 'Not for navigation.';
  if (st.water === 'land' || st.water === 'river' || !st.hours.length) return [safe];
  const made = st.wind ? `Worked out here from the wind and the shape of the water · wind ${age(st.wind.run)}` : 'Worked out here from the wind and the shape of the water';
  if (st.water === 'lake' || st.water === 'inlet') return [made, 'An estimate: depth and ice are not in it.', what, safe];
  return [
    ...(st.coastal ? [`Environment Canada wave model (RDWPS), 2.5 km, 2 days · ${age(st.coastal)}`] : []),
    ...(st.global ? [`${st.coastal ? 'Then ' : ''}Météo-France wave model (MFWAM), 8 km, 10 days · ${age(st.global)}`] : []),
    what, safe,
  ];
}

export const waves: LayerSlots = {
  id: 'waves',
  title: 'Waves',
  menu: { group: 'water', place: 3 },
  swatches: [waveGradient()],
  method,
  methodSources: sources,
  pinNeeds: [],
  saveNeeds: [],
  onlineOnly: true,
  ownData: true,
  ownWater: true,
  ownHours: true,
  mapSwitch: 'shown',
  // The buoys measure the whole height, not the swell's part of it.
  get stationReading() { return swellOnly() ? undefined : 'waves' as const; },
  binOptions: [3, 6, 12],
  binDefault: 3,
  chartLabel: 'How high the waves are across the window. Drag to move through time.',
  legend,
  scale: () => ({ bars: [waveGradient()], low: '0', high: `${formatWaterNumber(12, 0)}+ ${metres()}` }),
  readout: () => readout(),
  summary: () => ({ kind: 'whole', lines: [readout().value], label: '' }),
  // The shell draws the bars; with none to draw, its status line says why.
  drawChart: (ctx, w, h) => ctx.clearRect(0, 0, w, h),
  hero: () => hero(),
  facts: () => facts(),
  bars: (_pin, start, end, binHours) => bars(start, end, binHours),
  details,
  inView: () => null,
  footer,
  settings,
  settingsNote: 'Swell comes from storms far away. Close in, the sea is drawn in 3D: heights 4 times life size, lake waves larger.',
};
