// The Tides layer (Kaden, Dec 26 2026): how high the water stands and how fast
// it runs, at the pin and on the map. The heights are worked out from the
// nearest tide station's waves, with the weather's part from the sea level
// forecast; up the Fraser from its gauges, and Pitt Lake from the river. One
// switch over the map picks height or flow. Reads what the app holds
// (core/tide/state.ts); never sees a provider.
import type { Bars, Bin, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting } from '../contract';
import { moonPhase } from '../../core/sun/astro';
import { flowColour, flowGradient, heightColour, heightGradient } from '../../core/tide/colours';
import { GAUGES } from '../../core/tide/places';
import { at, turnsOf, type Turn } from '../../core/tide/series';
import { tideState } from '../../core/tide/state';
import { nearestStation, stationNamed, stationTide } from '../../core/tide/stations';
import { causesAt, levelAt, middleAbove, middleOf, type Water } from '../../core/tide/water';
import { timeBins } from '../../core/time/bins';
import { dayStart } from '../../core/time/window';
import { elevationValue, formatAxisTime, formatClock, formatCursorTime, formatDayLabel, formatDistance, formatKnots, formatWaterNumber, formatWaterRate, formatWaterSigned, unitLabel, unitSystem } from '../../core/units/format';
import { method, sources } from './method';

export { tideDrawField, tideRenderStyle } from './fill';

const H = 3_600_000, DAY = 24 * H, KNOT = 1.943844;
/** Slower than this (m an hour), the water is turning. */
const TURNING = 0.06;
const settings: Setting[] = [
  { key: 'shown', title: 'Map shows', kind: 'segmented', default: 'height', options: [{ value: 'height', label: 'Height' }, { value: 'flow', label: 'Flow' }] },
];

const metres = () => unitLabel('elevation');
const flowing = () => tideState().shown === 'flow';
const cursorTime = () => (tideState().cursor ?? new Date()).getTime();

/** A station's height on its tag: rising or falling, and how high above the chart's zero. */
export const stationTag = (level: number, middle: number, rising: boolean) => ({ text: `${rising ? '▲' : '▼'} ${formatWaterNumber(level + middle)}`, color: heightColour(level) });

// ---- the water at the pin

/** The pin's water with its level from the middle, and the middle above the zero heights are counted from; null while loading or without a tide. */
function here(): { water: Water; level: (t: number) => number; middle: number } | null {
  const { all, water, surge, rivers, open, waiting } = tideState();
  if (!all || !water || waiting || water.kind === 'none') return null;
  const known = { all, surge, rivers, open }, middle = middleAbove(water, known);
  return Number.isFinite(middle) ? { water, middle, level: (t) => levelAt(water, known, t) } : null;
}
/** The turns between two times, kept while the redraws of one moment ask for the same ones. */
const kept = new Map<string, { inputs: unknown[]; out: Turn[] }>();
function turns(from: number, to: number): Turn[] {
  const h = here(), st = tideState(), key = `${from}|${to}`, inputs = [st.water, st.surge, st.rivers, st.open], had = kept.get(key);
  if (!h) return [];
  if (had && had.inputs.every((x, i) => x === inputs[i])) return had.out;
  const out = turnsOf(h.level, from, to);
  if (kept.size > 12) kept.clear();
  kept.set(key, { inputs, out });
  return out;
}
/** The highest and the lowest water at the pin between two times; null where there is no tide, or none known yet. */
export function tideBetween(from: Date, to: Date): { high: string; low: string; unit: string } | null {
  const h = here(), all = h ? turns(from.getTime(), to.getTime()) : [];
  const of = (high: boolean) => all.filter((x) => x.high === high).map((x) => x.level + h!.middle);
  const high = of(true), low = of(false);
  return high.length && low.length ? { high: formatWaterNumber(Math.max(...high)), low: formatWaterNumber(Math.min(...low)), unit: metres() } : null;
}
/** What to say while there is no level: it has no tide, or is still loading, or did not come. */
const waiting = (): string => { const st = tideState(); return st.water?.kind === 'none' ? 'No tide' : st.water && st.problem ? st.problem : '…'; };

/** The current at the pin: knots, and the way it comes from (degrees, as arrows want it). */
function stream(t: number): { knots: number; from: number } | null {
  const f = tideState().flow;
  if (!f || f === 'none') return null;
  const u = at(f.east, t), v = at(f.north, t);
  return Number.isFinite(u) && Number.isFinite(v) ? { knots: Math.hypot(u, v) * KNOT, from: ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360 } : null;
}
const noStream = (): string => {
  const { flow, problem, water } = tideState();
  if (water?.on === 'land') return 'On land';
  if (flow === 'none') return 'No current forecast here';
  return flow ? 'Past the forecast' : problem ?? '…';
};
const WAYS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'];
const towards = (from: number) => WAYS[Math.round(((from + 180) % 360) / 45) % 8]!;

/** When the stream is next weakest and strongest, read every 10 minutes to the end of its forecast. */
function streamTurns(from: number, most: number): { t: number; strong: boolean; knots: number; from: number }[] {
  const out: { t: number; strong: boolean; knots: number; from: number }[] = [];
  // A change smaller than this (knots) is not a turn of the stream.
  const REAL = 0.3, first = stream(from);
  if (!first) return out;
  let best = { t: from, ...first }, up: boolean | null = null;
  for (let t = from + H / 6; out.length < most; t += H / 6) {
    const s = stream(t);
    if (!s) break;
    if (up === null) { if (Math.abs(s.knots - best.knots) > REAL) { up = s.knots > best.knots; best = { t, ...s }; } continue; }
    if (up ? s.knots > best.knots : s.knots < best.knots) best = { t, ...s };
    else if (Math.abs(s.knots - best.knots) > REAL) { out.push({ strong: up, ...best }); up = !up; best = { t, ...s }; }
  }
  return out;
}

// ---- the card

/** Why a place has no tide, in a few words. */
const noTide = (w: Water): string => (w.basin ? 'This lake is not tidal' : w.on === 'land' ? 'On land' : w.on === 'fresh' ? 'The tide does not reach here' : 'Too far from the sea');

function hero(): Hero | null {
  const st = tideState(), t = cursorTime();
  if (flowing()) {
    const s = stream(t);
    if (s) return { value: formatKnots(s.knots), unit: 'kn', chip: { text: s.knots < 0.1 ? 'Slack' : `Running ${towards(s.from)}`, color: flowColour(s.knots) } };
    return st.flow === null && !st.problem ? null : { value: '–', unit: 'kn', chip: { text: noStream(), color: 'var(--ink-3)' } };
  }
  if (st.water?.kind === 'none') return { value: 'No tide', unit: '', chip: { text: st.problem ?? noTide(st.water), color: 'var(--ink-3)' } };
  const h = here(), v = h ? h.level(t) : NaN;
  if (!h || !Number.isFinite(v)) return st.problem ? { value: '–', unit: metres(), chip: { text: st.problem, color: 'var(--ink-3)' } } : null;
  const rate = h.level(t + H / 2) - h.level(t - H / 2);
  let text = `${rate > 0 ? 'Rising' : 'Falling'} ${formatWaterRate(rate)}`;
  if (Math.abs(rate) < TURNING) { const turn = turns(t - 1.5 * H, t + 1.5 * H).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]; if (turn) text = turn.high ? 'High water' : 'Low water'; }
  return { value: formatWaterNumber(v + h.middle), unit: metres(), chip: { text, color: heightColour(v) } };
}

function readout(): Readout {
  const t = cursorTime();
  if (flowing()) { const s = stream(t); return s ? { value: `${formatKnots(s.knots)} kn`, color: flowColour(s.knots) } : { value: noStream() }; }
  const h = here(), v = h ? h.level(t) : NaN;
  if (!h || !Number.isFinite(v)) return { value: waiting() };
  return { value: `${h.level(t + H / 4) >= h.level(t - H / 4) ? '▲' : '▼'} ${formatWaterNumber(v + h.middle)} ${metres()}`, color: heightColour(v) };
}

function facts(): Fact[] {
  const st = tideState(), t = cursorTime();
  if (flowing()) return streamTurns(t, 2).map((x) => ({ label: `${x.strong ? 'Strongest' : 'Weakest'} ${formatClock(new Date(x.t))}`, value: `${formatKnots(x.knots)} kn` }));
  if (st.water?.kind === 'none') return Number.isFinite(st.water.km) ? [{ label: 'Nearest tide', value: formatDistance(st.water.km, undefined, true) }] : [];
  const h = here();
  if (!h) return [];
  const next = turns(t, t + 30 * H).filter((x) => x.t > t);
  return [next.find((x) => x.high), next.find((x) => !x.high)].filter((x) => x !== undefined).sort((a, b) => a.t - b.t)
    .map((x) => ({ label: `${x.high ? 'High' : 'Low'} ${formatClock(new Date(x.t))}`, value: `${formatWaterNumber(x.level + h.middle)} ${metres()}` }));
}

const NOTHING = { lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
function bars(start: Date, end: Date, binHours: number): Bars | null {
  const bins = timeBins([], start, end, binHours);
  if (flowing()) {
    const speeds = bins.map((b) => stream((b.start.getTime() + b.end.getTime()) / 2));
    if (!speeds.some((s) => s)) return null;
    return {
      bins: bins.map((b, k): Bin => { const s = speeds[k]; return { start: b.start, end: b.end, ...(s ? { lo: 0, hi: s.knots, label: binHours > 1 || b.start.getUTCHours() % 2 === 0 ? formatKnots(s.knots) : '', colorLo: flowColour(0.3 * s.knots), colorHi: flowColour(s.knots) } : NOTHING) }; }),
      arrows: speeds.map((s) => (s ? s.from : NaN)),
      min: 0, max: Math.max(2, ...speeds.map((s) => s?.knots ?? 0)) * 1.05,
      caption: `Each bar: speed of the water in knots, ${binHours} h · arrow: the way it runs`,
    };
  }
  const h = here();
  if (!h) return null;
  // The scale holds still as the time moves: the highest and lowest water round the chart's days.
  const day = dayStart(start).getTime(), around = turns(day - DAY, day + 5 * DAY).map((x) => x.level + h.middle);
  if (!around.length) return null;
  const inside = turns(day - 3 * H, day + 3 * DAY + 3 * H), min = Math.min(0, ...around), max = Math.max(...around);
  return {
    bins: bins.map((b): Bin => {
      const a = b.start.getTime(), z = b.end.getTime(), turn = inside.find((x) => x.t >= a && x.t < z);
      let sum = 0, n = 0;
      for (let t = a; t <= z; t += H / 6) { sum += h.level(t); n++; }
      const level = turn ? turn.level : sum / n;
      if (!Number.isFinite(level)) return { start: b.start, end: b.end, ...NOTHING };
      return { start: b.start, end: b.end, lo: min, hi: Math.max(min + 0.02, level + h.middle), label: turn ? formatWaterNumber(turn.level + h.middle) : '', colorLo: heightColour(-h.middle * 0.75), colorHi: heightColour(level) };
    }),
    min, max: max + (max - min) * 0.02, guide: h.middle,
    caption: `Each bar: ${binHours} h, ${metres()} above ${zero(h.water)} · dashed: middle level`,
  };
}
/** What heights are counted from, in words. */
const zero = (w: Water): string => (w.kind === 'river' ? 'the gauge’s zero' : w.kind === 'lake' || w.kind === 'open' ? 'its lowest this month' : 'the lowest tides');

// ---- card up

function flowCards(): Card[] {
  const t = cursorTime(), found = streamTurns(t, 6);
  if (!found.length) return [{ kind: 'status', icon: 'info', text: tideState().flow === null && !tideState().problem ? 'Still loading.' : noStream(), note: 'The current is forecast for the sea, not for lakes, rivers or the narrowest inlets.' }];
  return [{
    kind: 'rows', title: 'Turns of the stream',
    rows: found.map((x) => ({ label: `${x.strong ? 'Strongest' : 'Weakest'} ${formatCursorTime(new Date(x.t))}`, value: `${formatKnots(x.knots)} kn${x.strong ? ` ${towards(x.from)}` : ''}` })),
    note: 'The narrowest passes, like Skookumchuck and Seymour, run faster than this forecast can see. There, use the published times for the pass.',
  }];
}

function sumCard(w: Water, t: number): Card | null {
  const st = tideState();
  if (!w.station || !st.all) return null;
  const c = causesAt(st.all, w.station, t), weather = at(st.surge, t), known = Number.isFinite(weather);
  // Shown to the hundredth, and the parts still add up: what rounding leaves goes to the moon, the largest.
  const round = (m: number) => Math.round(elevationValue(m) * 100), back = (n: number) => n / 100 / elevationValue(1);
  const base = round(w.station.middle), sun = round(c.sun), season = round(c.season), air = known ? round(weather) : 0, total = round(w.station.middle + c.moon + c.sun + c.season + (known ? weather : 0));
  const signed = (n: number) => formatWaterSigned(back(n), 2);
  return {
    kind: 'sum', title: 'What makes this height', meta: `${formatCursorTime(new Date(t))}, ${metres()}`,
    total: { label: 'Height', text: formatWaterNumber(back(total), 2), color: heightColour(c.moon + c.sun + c.season + (known ? weather : 0)) },
    base: { label: 'Middle', text: formatWaterNumber(back(base), 2), color: heightColour(0) },
    factors: [
      { label: 'Moon', text: signed(total - base - sun - season - air) }, { label: 'Sun', text: signed(sun) },
      { label: 'Season', text: signed(season) }, { label: 'Weather', text: known ? signed(air) : '–' },
    ],
  };
}

function turnsCard(h: NonNullable<ReturnType<typeof here>>, ctx: DetailContext): Card | null {
  const first = dayStart(ctx.cursor).getTime(), days = new Map<string, Extract<Card, { kind: 'turns' }>['days'][number]>();
  for (const x of turns(first, first + 5 * DAY)) {
    const when = new Date(x.t), label = formatDayLabel(when, ctx.now), day = days.get(label) ?? { label, turns: [] };
    day.turns.push({ high: x.high, text: formatWaterNumber(x.level + h.middle), time: formatClock(when), color: heightColour(x.level), past: x.t < ctx.now.getTime() });
    days.set(label, day);
  }
  return days.size ? { kind: 'turns', title: 'Highs and lows', meta: `${metres()} above ${zero(h.water)}`, days: [...days.values()].slice(0, 5) } : null;
}

/** The tide coming up the Fraser: the sea at the top, then each gauge further from it. */
function riverCard(w: Water, ctx: DetailContext): Card | null {
  const { all, rivers, surge } = tideState();
  if (!all || !rivers.size) return null;
  const sea = stationNamed(all, 'Steveston', 49.12, -123.19), binHours = ctx.binHours ?? 1, bins = timeBins([], ctx.start, ctx.end, binHours);
  const rows = [
    ...(sea ? [{ name: 'The sea', of: 'sea', level: (t: number) => { const s = at(surge, t); return stationTide(all, sea, t) + (Number.isFinite(s) ? s : 0); } }] : []),
    ...['Port Mann', 'Pitt River', 'Pitt Lake', ...GAUGES.slice(2).map((g) => g.name)].flatMap((name) => { const s = rivers.get(name); return s ? [{ name, of: name, level: (t: number) => at(s, t) - middleOf(s).middle }] : []; }),
  ].reverse();
  return {
    kind: 'height-time', title: 'Up the river', meta: 'the sea at the top, tap a cell', times: bins.map((b) => b.start), binHours, cursor: ctx.cursor,
    heights: rows.map((_, k) => k), names: rows.map((r) => r.name), pinRow: rows.findIndex((r) => r.of === (w.kind === 'sea' ? 'sea' : w.name)),
    cells: rows.map((r) => bins.map((b) => { const v = r.level((b.start.getTime() + b.end.getTime()) / 2); return Number.isFinite(v) ? { color: heightColour(v), text: `${formatWaterSigned(v)} ${metres()} from its middle` } : { color: '', text: 'Not known' }; })),
  };
}

const MONTH = 30;
let monthKept: { key: string; card: Card } | null = null;
/** The month ahead: each day's lowest and highest tide, without the weather, which is not known that far. */
function monthCard(w: Water, now: Date): Card | null {
  const all = tideState().all, station = w.station;
  if (!all || !station) return null;
  const first = dayStart(now), key = `${station.name}|${station.lat}|${first.getTime()}|${unitSystem()}`;
  if (monthKept?.key === key) return monthKept.card;
  const starts = Array.from({ length: MONTH + 1 }, (_, k) => dayStart(new Date(first.getTime() + (k * 24 + 2) * H)).getTime());
  const lit = starts.map((t) => moonPhase(new Date(t + 12 * H)).lit), before = moonPhase(new Date(starts[0]! - 12 * H)).lit;
  const days = starts.slice(0, MONTH).map((a, k) => {
    let lo = Infinity, hi = -Infinity;
    for (let t = a; t <= starts[k + 1]!; t += H / 4) { const v = stationTide(all, station, t); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const was = k ? lit[k - 1]! : before, is = lit[k]!, next = lit[k + 1]!;
    return {
      label: k === 0 ? 'Today' : k % 5 === 0 && k < MONTH - 1 ? shortDate(new Date(a + 12 * H)) : '',
      lo: elevationValue(lo + station.middle), hi: elevationValue(hi + station.middle), top: hi,
      colors: Array.from({ length: 7 }, (_, q) => heightColour(lo + ((hi - lo) * q) / 6)),
      moon: is > was && is >= next && is > 0.9 ? 'full' as const : is < was && is <= next && is < 0.1 ? 'new' as const : undefined,
    };
  });
  const top = Math.max(...days.map((d) => d.top)), step = unitSystem() === 'imperial' ? 4 : 1;
  const card: Card = {
    kind: 'month', title: `The next ${MONTH} days`, meta: `tide alone, low to high, ${metres()}`,
    days: days.map(({ top: t, ...d }) => ({ ...d, text: t === top ? formatWaterNumber(top + station.middle) : undefined })),
    lines: Array.from({ length: 16 }, (_, k) => k * step),
    caption: '○ full moon · ● new moon. The biggest swings come with them, the smallest in between.',
  };
  monthKept = { key, card };
  return card;
}
const shortDate = (d: Date): string => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);

/** How much a level swings in a day on average, over the days round now. */
function swing(level: (t: number) => number, now: number): number {
  const found = turnsOf(level, now - 2 * DAY, now + 2 * DAY).map((x) => x.level);
  return found.length ? Math.max(...found) - Math.min(...found) : NaN;
}
const swingText = (m: number) => (Number.isFinite(m) ? `${formatWaterNumber(m)} ${metres()}` : '–');

function details(ctx: DetailContext): Card[] {
  const st = tideState(), w = st.water, t = ctx.cursor.getTime(), now = ctx.now.getTime();
  if (flowing()) return flowCards();
  if (!w || !st.all) return [{ kind: 'status', icon: 'info', text: st.problem ?? 'Still loading.' }];
  if (w.kind === 'none') {
    if (w.basin) return [{
      kind: 'rows', title: 'Why there is no tide',
      rows: [
        { label: 'Tide measured here', value: `under ${unitSystem() === 'imperial' ? '½ in' : '1 cm'}` },
        { label: 'Lake above the sea', value: `about ${formatWaterNumber(10, 0)} ${metres()}` },
        { label: 'Tide reaches up the Fraser to', value: 'past Mission' },
      ],
      note: 'From a month of readings at the lake’s own gauge, November 26 to December 26 2026. Its level follows rain and melt.',
    }];
    return [{ kind: 'rows', title: 'Nearest tide', rows: w.station ? [{ label: w.station.name, value: formatDistance(w.km, undefined, true) }] : [], note: 'Put the pin on the sea to see its tide. Most lakes have none that can be measured.' }];
  }
  const h = here();
  if (!h) return [{ kind: 'status', icon: 'info', text: st.problem ?? 'Still loading.' }];
  const out: (Card | null)[] = [];
  if (w.kind === 'sea') out.push(sumCard(w, t));
  if (w.kind === 'lake') {
    const river = st.rivers.get('Pitt River'), sea = stationNamed(st.all, 'Steveston', 49.12, -123.19), all = st.all;
    const inRiver = river ? at(river, t) - at(st.rivers.get(w.name), t) : NaN;
    out.push({
      kind: 'rows', title: 'How the tide gets here', meta: 'swing over these days',
      rows: [
        { label: 'Steveston, on the sea', value: sea ? swingText(swing((x) => stationTide(all, sea, x), now)) : '–' },
        { label: 'Pitt River', value: river ? swingText(swing((x) => at(river, x), now)) : '–' },
        { label: 'Pitt Lake', value: swingText(swing(h.level, now)) },
        { label: 'Now', value: Number.isFinite(inRiver) ? (inRiver > 0 ? 'filling from the river' : 'draining to the river') : '–' },
      ],
      note: 'No gauge reads the lake. Its level is worked out from the Pitt River gauge and the swing measured in the 1970s, so it is an estimate.',
    });
  }
  out.push(turnsCard(h, ctx));
  // Near the Fraser, the tide's way up it.
  if (w.kind !== 'open' && (w.kind !== 'sea' || st.rivers.size)) out.push(riverCard(w, ctx));
  if (w.basin === 'Sechelt Inlet') {
    const all = st.all, outside = nearestStation(all, 49.63, -124.06);
    out.push({
      kind: 'rows', title: 'A slow, small tide', meta: 'swing over these days',
      rows: [
        { label: `Outside, at ${outside?.station.name ?? 'the sea'}`, value: outside ? swingText(swing((x) => stationTide(all, outside.station, x), now)) : '–' },
        { label: 'In here', value: swingText(swing((x) => stationTide(all, w.station!, x), now)) },
        { label: 'Through', value: 'Skookumchuck Narrows' },
      ],
      note: 'All the water for this inlet squeezes through one narrow pass, so the tide inside never catches up.',
    });
  }
  out.push(monthCard(w, ctx.now));
  return out.filter((c) => c !== null);
}

function legend(doc: Document): HTMLElement {
  const flow = flowing(), root = doc.createElement('div');
  root.className = 'legend legend-scale';
  const unit = doc.createElement('span'), track = doc.createElement('span'), strip = doc.createElement('span'), ticks = doc.createElement('span');
  unit.className = 'legend-unit'; unit.textContent = flow ? 'Water speed, kn' : `${metres()} from the middle level`;
  track.className = 'legend-track'; strip.className = 'legend-bar legend-bar-wide'; ticks.className = 'legend-ticks';
  strip.style.background = flow ? flowGradient() : heightGradient();
  const named: [number, string][] = flow ? [[0, '0'], [0.4, '1'], [0.6, '2'], [0.8, '3'], [1, '5']] : [-3, -1, 0, 1, 3].map((m) => [(m + 3) / 6, unitSystem() === 'imperial' ? formatWaterSigned(m, 0) : m > 0 ? `+${m}` : m < 0 ? `−${-m}` : '0']);
  for (const [place, text] of named) {
    const tick = doc.createElement('span');
    tick.style.setProperty('--at', `${place * 100}%`);
    tick.textContent = text;
    ticks.append(tick);
  }
  track.append(strip, ticks);
  root.append(unit, track);
  return root;
}

function footer(): string[] {
  const st = tideState(), w = st.water, safe = 'Not for navigation.';
  if (flowing()) {
    if (!st.flow || st.flow === 'none') return [safe];
    const { first, then } = st.flow.of, squares = first.km < 1 ? `${first.km * 1000} m` : `${first.km} km`;
    return [`${first.name}, ${squares} · run of ${formatAxisTime(first.run)}`, ...(then ? [`Before and after its 2 days: ${then.name}, ${then.km} km`] : []), safe];
  }
  if (!w || w.kind === 'none') return [safe];
  if (w.kind === 'river') return [`${w.name} gauge, Water Survey of Canada, ${formatDistance(w.km)} away${st.read ? ` · read ${formatCursorTime(st.read)}` : ''}`, 'Carried ahead with the tide and the weather at the river’s mouth.', safe];
  if (w.kind === 'lake') return ['Pitt River gauge, Water Survey of Canada, carried through to the lake', `An estimate. ${safe}`];
  if (w.kind === 'open') return [`World sea level forecast (Mercator Ocean, via Open-Meteo), 8 km, tide and weather together${st.openRun ? ` · run of ${formatAxisTime(st.openRun)}` : ''}`, 'Needs a connection: no tide station is near.', safe];
  return [`Tide at ${w.name}, ${formatDistance(w.km)} away: worked out on the phone, works offline`, st.surge ? 'Weather part: ECCC GDSPS, 10 days ahead' : st.problem ?? 'Finding the weather’s part…', safe];
}

export const tide: LayerSlots = {
  id: 'tide',
  title: 'Tides',
  menu: { group: 'water', place: 2 },
  swatches: [heightGradient(), flowGradient()],
  method,
  methodSources: sources,
  pinNeeds: [],
  saveNeeds: [],
  onlineOnly: true,
  ownData: true,
  ownWater: true,
  ownHours: true,
  mapSwitch: 'shown',
  // The gauges measure how high the water stands, not how it runs.
  get stationReading() { return flowing() ? undefined : 'waterLevel' as const; },
  binOptions: [1, 3],
  binDefault: 1,
  chartLabel: 'How high the water stands, or how fast it runs, across the window. Drag to move through time.',
  legend,
  scale: () => (flowing() ? { bars: [flowGradient()], low: '0', high: '5+ kn' } : { bars: [heightGradient()], low: formatWaterSigned(-3, 0), high: `${formatWaterSigned(3, 0)} ${metres()}` }),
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
  settingsNote: 'Height is above the lowest tides, as in the tide tables. Flow is how fast and which way the water runs.',
};
