// The Rivers layer (Kaden, Dec 26 2026): how high Canada's and the United States' rivers stand, each
// against its own record, and how they change over the next day. At a gauge:
// its level and flow, measured and forecast, and the rapids with their class
// at that flow. Elsewhere: an estimate from the gauges nearby. Reads what the
// app holds (core/rivers/state.ts); never sees a provider.
import type { Bars, Bin, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting } from '../contract';
import { changeColour, changeGradient, placeColour, placeGradient, UNKNOWN } from '../../core/rivers/colours';
import { changeAt, HOUR, isState, levelAtFlow, lineAt, placeOf, placeWord, type GaugeLine, type RiverGauge } from '../../core/rivers/gauges';
import { areaContains } from '../../core/sources/area';
import { BC, CANADA_AND_US } from '../../core/sources/areas';
import { flowEstimate, type FlowEstimate, type FlowWay } from '../../core/rivers/flow';
import { changesAt, flowsAt, placesAt, reachValue, type Reach } from '../../core/rivers/network';
import { runAt, stepAt, type RapidsRun } from '../../core/rivers/runs';
import { riversState } from '../../core/rivers/state';
import { distanceKm } from '../../core/stations/stations';
import { timeBins } from '../../core/time/bins';
import { dayStart } from '../../core/time/window';
import { flowUnit, formatArea, formatAxisTime, formatChange, formatCursorTime, formatDayLabel, formatDistance, formatFlow, formatFlowNumber, formatMinutesAgo, formatMm, formatWaterNumber, formatWaterSigned, unitLabel } from '../../core/units/format';
import { method, sources } from './method';

const DAY = 24 * HOUR;
/** A gauge whose zero is the sea's reads tens of metres or more: its flow says more than its level. */
export const HIGH_ZERO = 12;
/** Rapids this near the pin are listed, and at most so many. */
const NEAR_KM = 8, MOST_NEAR = 4;

const settings: Setting[] = [
  { key: 'shown', title: 'Map shows', kind: 'segmented', default: 'level', options: [{ value: 'level', label: 'Level' }, { value: 'change', label: 'Change' }] },
];
const metres = () => unitLabel('elevation');
const changing = () => riversState().shown === 'change';

interface Here { gauge: RiverGauge; line: GaugeLine; index: number }
function here(): Here | null {
  const { gauges, lines, pin } = riversState(), i = pin?.gauge ?? null;
  return i !== null && gauges[i] && lines[i] ? { gauge: gauges[i], line: lines[i], index: i } : null;
}
const reachHere = (): Reach | null => riversState().pin?.reach ?? null;

/** All gauges' places or changes at a time, kept while the redraws of one moment ask for the same ones. */
const kept = new Map<string, { lines: unknown; v: number[] }>();
const reckon = { place: placesAt, change: changesAt, flow: flowsAt };
function all(what: keyof typeof reckon, t: number): number[] {
  const st = riversState(), key = `${what}|${t}`, had = kept.get(key);
  if (had && had.lines === st.lines) return had.v;
  const v = reckon[what](st.gauges, st.lines, st.near, t);
  if (kept.size > 200) kept.clear();
  kept.set(key, { lines: st.lines, v });
  return v;
}
export const placesNow = (t: number): number[] => all('place', t);
export const changesNow = (t: number): number[] => all('change', t);

const flowAt = (h: Here, t: number) => lineAt(h.line, 'flow', t);
const levelAt = (h: Here, t: number) => { const v = lineAt(h.line, 'level', t); return v < HIGH_ZERO ? v : NaN; };
const placeAt = (h: Here, t: number) => { const q = flowAt(h, t); return h.gauge.pct && Number.isFinite(q) ? placeOf(h.gauge.pct, q) : NaN; };
const estimate = (t: number) => { const r = reachHere(); return r ? reachValue(r, placesNow(t)) : NaN; };
/** An estimate whose likely most is over this many times its middle is too rough for one number: the card says high or low, and gives the flow as a range. */
const ROUGH = 2.5;
const flowHere = (t: number): FlowEstimate | null => { const r = reachHere(); return r?.joined ? flowEstimate(r.joined, r.gauges, riversState().gauges, all('flow', t)) : null; };
const sureFlow = (t: number): FlowEstimate | null => { const e = flowHere(t); return e && e.hi / e.flow <= ROUGH ? e : null; };
/** An estimated flow never looks like a measured one: "~" goes before it, and no more than two figures. */
const twoFigures = (q: number) => formatFlowNumber(Number(q.toPrecision(2)));
const aboutFlow = (q: number) => `~${twoFigures(q)}`;
const likely = (e: FlowEstimate) => `${twoFigures(e.lo)}–${twoFigures(e.hi)} ${flowUnit()}`;
const changeHere = (t: number) => { const h = here(), r = reachHere(); return h ? changeAt(h.line, t) : r ? reachValue(r, changesNow(t)) : NaN; };
const floorOf = (h: Here): number => h.gauge.rate?.[2] ?? NaN;

/** Rivers further than this (km) from any gauge are not drawn (tools/rivers/draw.mjs). */
const FAR_KM = 160;
/** The province the pin is in, as the gauges there or near say. */
function province(): string | undefined {
  const { gauges, pin } = riversState(), i = pin?.gauge ?? pin?.reach?.gauges[0]?.index;
  return i === undefined ? undefined : gauges[i]?.prov;
}
/** Only rivers in BC and the US have a forecast. */
const forecastHere = () => (province() ?? 'BC') === 'BC' || isState(province());

/** Why the pin has no river, or no number yet. */
function waiting(): string {
  const st = riversState();
  if (st.problem && !st.lines.some((l) => Number.isFinite(l.end))) return st.problem;
  if (!st.pin || st.waiting) return '…';
  if (here() || st.pin.reach) return forecastHere() ? 'Past the forecast' : st.cursor > Date.now() ? 'No forecast here' : 'No reading here';
  return st.pin.failed || !areaContains(CANADA_AND_US, st.pin.lon, st.pin.lat) || !st.gauges.some((g) => g.pct && distanceKm(g, st.pin!) < FAR_KM) ? 'No river data here' : 'No river here';
}
const NONE: Record<string, { value: string; chip: string }> = { 'No river here': { value: 'No river', chip: 'Tap closer to a river' }, 'No river data here': { value: 'No data', chip: 'No river gauges near here' } };

// ---- the card

function hero(): Hero | null {
  const t = riversState().cursor, h = here();
  if (h) {
    const level = levelAt(h, t), q = flowAt(h, t), p = placeAt(h, t);
    const chip = Number.isFinite(p) ? { text: p >= 8 ? placeWord(p) : `${placeWord(p)} for this river`, color: placeColour(p) } : { text: 'No long record here', color: 'var(--ink-3)' };
    if (Number.isFinite(level)) return { value: formatWaterNumber(level, 2), unit: metres(), chip };
    if (Number.isFinite(q)) return { value: formatFlowNumber(q), unit: flowUnit(), chip };
    return { value: '–', unit: metres(), chip: { text: riversState().waiting ? 'Reading the gauge…' : t > h.line.end * HOUR ? 'No forecast for this gauge' : 'No reading', color: 'var(--ink-3)' } };
  }
  const p = estimate(t), why = waiting(), flow = sureFlow(t);
  if (flow) return { value: aboutFlow(flow.flow), unit: flowUnit(), chip: { text: Number.isFinite(p) ? `Estimate · ${placeWord(p).toLowerCase()}` : 'No gauge, estimate', color: Number.isFinite(p) ? placeColour(p) : 'var(--ink-3)' } };
  if (Number.isFinite(p)) return { value: placeWord(p), unit: '', chip: { text: 'No gauge, estimate', color: placeColour(p) } };
  if (why === '…') return null;
  const none = NONE[why];
  return { value: none?.value ?? '–', unit: '', chip: { text: riversState().pin?.failed ? 'River lines did not load' : none?.chip ?? why, color: 'var(--ink-3)' } };
}

function readout(): Readout {
  const t = riversState().cursor, h = here();
  if (changing()) { const v = changeHere(t); if (Number.isFinite(v)) return { value: formatChange(v), note: 'next 24 h', color: changeColour(v) }; }
  if (h) {
    const level = levelAt(h, t), q = flowAt(h, t), p = placeAt(h, t), color = Number.isFinite(p) ? placeColour(p) : undefined;
    if (Number.isFinite(level)) return { value: `${formatWaterNumber(level, 2)} ${metres()}`, note: Number.isFinite(q) ? formatFlow(q) : undefined, color };
    if (Number.isFinite(q)) return { value: formatFlow(q), color };
    return { value: waiting() };
  }
  const p = estimate(t), flow = sureFlow(t);
  if (flow) return { value: `${aboutFlow(flow.flow)} ${flowUnit()}`, note: 'estimate', color: Number.isFinite(p) ? placeColour(p) : undefined };
  return Number.isFinite(p) ? { value: placeWord(p), color: placeColour(p) } : { value: waiting() };
}

/** The nearest gauge along the water. */
function nearestOnRiver(r: Reach | null): { index: number; km: number; down: boolean } | null {
  const { below, above } = r?.joined ?? {}, up = above?.[0];
  if (below && !(up && up.km < below.km)) return { ...below, down: true };
  return up ? { ...up, down: false } : null;
}

function facts(): Fact[] {
  const t = riversState().cursor, h = here(), out: Fact[] = [];
  if (h) {
    const level = levelAt(h, t), next = levelAt(h, t + DAY), q = flowAt(h, t), change = changeAt(h.line, t);
    if (Number.isFinite(q) && Number.isFinite(level)) out.push({ label: 'Flow', value: formatFlow(q) });
    if (Number.isFinite(level) && level > floorOf(h)) out.push({ label: 'Depth', value: `~${formatWaterNumber(level - floorOf(h))} ${metres()}` });
    if (Number.isFinite(level) && Number.isFinite(next)) out.push({ label: 'In 24 h', value: `${formatWaterSigned(next - level, 2)} ${metres()}` });
    else if (Number.isFinite(change)) out.push({ label: 'Next 24 h', value: `${formatChange(change)} flow` });
    return out;
  }
  const r = reachHere(), v = changeHere(t), flow = flowHere(t), near = nearestOnRiver(r);
  if (flow) out.push({ label: flow.hi / flow.flow <= ROUGH ? 'Likely' : 'Flow', value: likely(flow) });
  if (flow && near) out.push({ label: 'Gauge', value: `${formatDistance(near.km, undefined, true)} ${near.down ? 'down' : 'up'}` });
  // The card has room for two beside a flow; the land is in the details.
  if (r && !flow) out.push({ label: 'Drains', value: formatArea(r.area) });
  if (r && out.length < 2 && Number.isFinite(v)) out.push({ label: 'Next 24 h', value: `${formatChange(v)} flow` });
  return out;
}

const NOTHING = { lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' };
const middle = (b: { start: Date; end: Date }) => (b.start.getTime() + b.end.getTime()) / 2;
const runHere = (): RapidsRun | null => {
  const { pin, gauges } = riversState();
  return pin ? runAt({ gauge: pin.gauge !== null ? gauges[pin.gauge]?.id : undefined, lat: pin.lat, lon: pin.lon, area: pin.reach?.area ?? 0 }) : null;
};

function bars(start: Date, end: Date, binHours: number): Bars | null {
  const slots = timeBins([], start, end, binHours), h = here();
  if (!h) {
    if (!reachHere()) return null;
    const flows = slots.map((b) => sureFlow(middle(b)));
    if (sureFlow(riversState().cursor) && flows.some(Boolean)) {
      const top = Math.max(...flows.map((f) => f?.hi ?? 0)) * 1.03;
      return {
        bins: slots.map((b, k): Bin => { const f = flows[k], p = estimate(middle(b)); return f ? { start: b.start, end: b.end, lo: 0, hi: f.flow, ghost: f.hi, label: twoFigures(f.flow), colorLo: Number.isFinite(p) ? placeColour(p * 0.86) : UNKNOWN, colorHi: Number.isFinite(p) ? placeColour(p) : UNKNOWN } : { start: b.start, end: b.end, ...NOTHING }; }),
        min: 0, max: top, levels: [], caption: `Each bar: estimated flow, ${binHours} h, ${flowUnit()} · dashed: could be`,
      };
    }
    const bins = slots.map((b): Bin => { const p = estimate(middle(b)); return { start: b.start, end: b.end, ...(Number.isFinite(p) ? { lo: 0, hi: p, label: '', colorLo: placeColour(p * 0.8), colorHi: placeColour(p) } : NOTHING) }; });
    if (!bins.some((b) => Number.isFinite(b.hi))) return null;
    return { bins, min: 0, max: 10, levels: [{ at: 3, text: 'Low' }, { at: 5, text: 'High' }, { at: 9, text: 'Record' }], caption: `Each bar: how high for this river, ${binHours} h · estimated from gauges nearby` };
  }
  // By level where the gauge has one, else by flow.
  const t0 = riversState().cursor, byLevel = slots.some((b) => Number.isFinite(levelAt(h, middle(b)))) || Number.isFinite(levelAt(h, t0));
  const value = (t: number) => (byLevel ? levelAt(h, t) : flowAt(h, t)), known = slots.map((b) => value(middle(b))).filter(Number.isFinite);
  if (!known.length) return null;
  const floor = byLevel ? Math.min(Number.isFinite(floorOf(h)) ? floorOf(h) : Infinity, Math.min(...known) - 0.3) : 0;
  const bins = slots.map((b): Bin => {
    const t = middle(b), v = value(t), p = placeAt(h, t), hi = lineAt(h.line, 'hi', t);
    if (!Number.isFinite(v)) return { start: b.start, end: b.end, ...NOTHING };
    const ghost = byLevel ? levelAtFlow(h.gauge, h.line, hi) : hi;
    return {
      start: b.start, end: b.end, lo: floor, hi: v, label: byLevel ? formatWaterNumber(v) : formatFlowNumber(v),
      colorLo: Number.isFinite(p) ? placeColour(p * 0.86) : UNKNOWN, colorHi: Number.isFinite(p) ? placeColour(p) : UNKNOWN,
      ...(ghost > v + (byLevel ? 0.03 : v * 0.03) ? { ghost } : {}),
    };
  });
  const top = Math.max(...bins.map((b) => Math.max(b.hi || 0, b.ghost ?? 0))), run = runHere(), steps = run?.steps?.[h.gauge.id];
  const levels = (steps ?? []).map((q, i) => ({ at: byLevel ? levelAtFlow(h.gauge, h.line, q) : q, text: run!.classes![i]! })).filter((l) => l.at < top && l.at > floor);
  return {
    bins, min: floor, max: byLevel ? Math.max(top + 0.05, floor + 1) : top * 1.03, levels,
    caption: [`Each bar: ${byLevel ? `water level, ${binHours} h, ${metres()}` : `flow, ${binHours} h, ${flowUnit()}`}`, ...(levels.length ? ['lines: class of the rapids'] : []), ...(bins.some((b) => b.ghost) ? ['dashed: could reach'] : h.gauge.fc ? [] : ['no forecast for this gauge'])].join(' · '),
  };
}

// ---- card up

const CLASSES = (run: RapidsRun) => ['Too low', ...run.classes!];
/** How far along the class scale a flow is, 0 to 1: each step takes an even share. */
function along(steps: readonly number[], q: number): number {
  const ends = [0, ...steps, steps.at(-1)! * 1.6], i = Math.min(steps.length, ends.findIndex((_, k) => q < (ends[k + 1] ?? Infinity)));
  return Math.min(1, (i + (q - ends[i]!) / (ends[i + 1]! - ends[i]!)) / (steps.length + 1));
}
function rapidsCard(ctx: DetailContext): Card | null {
  const { pin, gauges, lines } = riversState(), run = runHere(), t = ctx.cursor.getTime(), now = ctx.now.getTime();
  if (!pin) return null;
  if (!run) {
    const near = pin.rapids.filter((r) => r.km < NEAR_KM);
    if (!near.length) return null;
    return {
      kind: 'rapids', title: 'Rapids', meta: `${near.length} within ${formatDistance(NEAR_KM, undefined, true)}`,
      list: near.slice(0, MOST_NEAR).map((r) => ({ badge: r.cls ?? null, name: r.name ?? `Rapids, ${formatDistance(r.km)} away`, note: r.name ? `${formatDistance(r.km)} away${r.cls ? '' : ' · no class on record'}` : r.cls ? 'No name on record' : 'No name or class on record' })),
      note: `Marked by ${areaContains(BC, pin.lon, pin.lat) ? 'the BC Freshwater Atlas' : 'the US Geological Survey and OpenStreetMap'}. No class does not mean easy.`,
    };
  }
  const list = run.rapids.map((r) => ({ badge: r.cls ?? null, name: r.name, note: r.note }));
  const index = pin.gauge !== null && run.gauges.includes(gauges[pin.gauge]!.id) ? pin.gauge : gauges.findIndex((g) => g.id === run.gauges[0]), g = gauges[index], line = lines[index];
  const steps = g && run.steps?.[g.id], q = line ? lineAt(line, 'flow', t) : NaN;
  if (!g || !line || !steps || !Number.isFinite(q)) return { kind: 'rapids', title: 'Rapids', meta: run.name, now: { text: `Class ${run.cls}`, note: 'the whole stretch' }, list, note: run.by };
  const say = (flow: number) => { const s = stepAt(steps, flow); return CLASSES(run)[s]!; }, next = lineAt(line, 'flow', t + DAY), cls = say(q);
  const noon = dayStart(ctx.now).getTime() + 12 * HOUR;
  const days = [{ label: 'Now', flow: lineAt(line, 'flow', now) }, ...[1, 2, 3, 4].map((k) => { const at = new Date(noon + k * DAY); return { label: formatDayLabel(at, ctx.now), flow: lineAt(line, 'flow', at.getTime()) }; })];
  return {
    kind: 'rapids', title: 'Rapids', meta: run.name,
    now: { text: cls === 'Too low' ? cls : `Class ${cls}`, note: `at ${formatFlow(q)}${pin.gauge === index ? '' : `, ${g.name} ${g.spot}`}` },
    scale: { steps: CLASSES(run), marks: steps.map((s) => formatFlowNumber(s)), at: along(steps, q), to: Number.isFinite(next) ? along(steps, next) : null },
    days: days.filter((d) => Number.isFinite(d.flow)).map((d) => ({ label: d.label, text: say(d.flow), note: formatFlowNumber(d.flow) })),
    list, note: run.by,
  };
}

function flowCard(h: Here, ctx: DetailContext): Card | null {
  const from = Math.max(h.line.from, Math.floor(ctx.start.getTime() / HOUR) - 1), to = Math.min(h.line.end, Math.ceil(ctx.end.getTime() / HOUR) + 1), points = [];
  for (let i = from; i <= to; i++) { const k = i - h.line.from, value = h.line.flow[k]!; if (Number.isFinite(value)) points.push({ at: new Date(i * HOUR), value, lo: h.line.lo[k]!, hi: h.line.hi[k]! }); }
  if (points.length < 2) return null;
  return { kind: 'measured-forecast', title: h.gauge.fc ? 'Measured and forecast' : 'Measured', meta: `flow, ${flowUnit()}`, start: ctx.start, end: ctx.end, cursor: ctx.cursor, now: new Date(Number.isFinite(h.line.read) ? h.line.read * HOUR : ctx.now.getTime()), points, format: formatFlowNumber, color: placeColour(6) };
}

function feedCard(h: Here, t: number): Card | null {
  const f = riversState().feeds.get(h.gauge.id);
  if (!f) return null;
  const end = Math.floor(t / HOUR) - f.from, over = (v: readonly number[]) => v.slice(end - 24, end).reduce((a, b) => a + b, 0);
  if (end < 24 || end > f.rain.length) return null;
  return {
    kind: 'stats', title: 'What feeds it', meta: `24 h to ${formatCursorTime(new Date(t))}`,
    stats: [['Rain', f.rain, 'runs off now'], ['Snowmelt', f.melt, 'runs off now'], ['New snow', f.snow, 'waits up high']].map(([label, v, sub]) => ({ label: label as string, value: formatMm(over(v as number[])), sub: sub as string })),
    note: `As water, averaged over the ${formatArea(h.gauge.area ?? 0)} that drain to this gauge. Snowmelt is a rough estimate from the warmth.`,
  };
}

function aroundCard(h: Here, ctx: DetailContext): Card | null {
  const st = riversState(), pin = st.pin!, binHours = ctx.binHours ?? 3, bins = timeBins([], ctx.start, ctx.end, binHours);
  const near = st.gauges.map((gauge, index) => ({ gauge, index, km: distanceKm(gauge, pin), line: st.lines[index]! })).filter((x) => x.gauge.pct && Number.isFinite(x.line.read)).sort((a, b) => a.km - b.km);
  const names = new Set<string>(), rows = near.filter((x) => (names.has(x.gauge.name) ? false : (names.add(x.gauge.name), true))).slice(0, 5).sort((a, b) => b.gauge.lat - a.gauge.lat);
  if (rows.length < 2) return null;
  return {
    kind: 'height-time', title: 'Rivers around here', meta: 'tap a cell', times: bins.map((b) => b.start), binHours, cursor: ctx.cursor,
    heights: rows.map((_, k) => k), names: rows.map((r) => r.gauge.name.replace(/ (River|Creek)$/, '')), pinRow: rows.findIndex((r) => r.index === h.index),
    cells: rows.map((r) => bins.map((b) => {
      const p = placeAt(r, middle(b));
      return Number.isFinite(p) ? { color: placeColour(p), text: `${r.gauge.name}: ${placeWord(p).toLowerCase()}, ${formatFlow(flowAt(r, middle(b)))}` } : { color: '', text: 'No forecast' };
    })),
    legend: { gradient: placeGradient(), ticks: [{ at: 0.2, text: 'Low' }, { at: 0.4, text: 'Usual' }, { at: 0.6, text: 'High' }, { at: 0.9, text: 'Record' }], unit: '' },
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Within this much of the average (%) is "about" it. */
const ABOUT = 5;

/** The past year day by day, against each month's average over all years on record (Kaden, Dec 27 2026). */
function yearCard(h: Here, t: number): Card | null {
  const { mon, pct, years, avg, since, id } = h.gauge;
  if (!mon || !pct) return null;
  const q = flowAt(h, t), when = new Date(t), month = when.getMonth(), first = when.getFullYear() * 12 + month - 11;
  const across = (year: number, m: number, day: number) => year * 12 + m - first + (day - 1) / new Date(year, m + 1, 0).getDate();
  const at = across(when.getFullYear(), month, when.getDate() + when.getHours() / 24), past = riversState().years.get(id);
  const line = (past?.flow ?? []).flatMap((value, i) => {
    if (value === null) return [];
    const d = new Date((past!.from + i) * DAY), x = across(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 0.5);
    return x >= 0 && x <= at ? [{ x, value }] : [];
  });
  const usual = avg?.[month], off = usual && usual[0]! > 0 && Number.isFinite(q) ? (q / usual[0]! - 1) * 100 : NaN, name = MONTHS[month]!;
  return {
    kind: 'year', title: 'The past year', meta: `flow, ${flowUnit()}`,
    now: usual ? {
      text: !Number.isFinite(off) ? formatFlow(usual[0]!) : Math.abs(off) < ABOUT ? 'About average' : off >= 200 ? `${formatWaterNumber(off / 100 + 1)}× average` : `${Math.round(Math.abs(off))}% ${off > 0 ? 'above' : 'below'} average`,
      note: Number.isFinite(off) ? `${formatFlowNumber(q)} now · ${name} average ${formatFlow(usual[0]!)}, ${usual[1]} years` : `${name} average, ${usual[1]} years`,
    } : undefined,
    months: Array.from({ length: 12 }, (_, k) => {
      const i = (first + k) % 12, m = mon[i];
      return { name: MONTHS[i]!, box: m ? { lo: m[0]!, hi: m[2]!, color: placeColour(placeOf(pct, m[1]!)) } : null, average: avg?.[i]?.[0] ?? null };
    }),
    line,
    at: Number.isFinite(q) ? { x: at, value: q } : null,
    format: formatFlowNumber,
    note: `${since ? `Averages: whole months since ${since}. ` : ''}Boxes: 8 days in 10, from ${years} years of readings since 2014.${line.length ? '' : ' The past year’s own line did not load.'}`,
  };
}

/** What an estimate rests on, and how far off each way was at gauges hidden one at a time (tools/rivers/hide.mjs). */
const WAYS: Record<FlowWay, string> = {
  between: 'Between gauges: the flow above, and a share of what comes in on the way, by the land here. At gauges hidden to test it, typically 10% off.',
  fork: 'A branch without a gauge: the flow below the fork, less what the other branches carry. At gauges hidden to test it, typically 38% off.',
  along: 'The gauge’s flow, made larger or smaller for the land that drains here. At gauges hidden to test it, typically 30% off.',
  nearby: 'No gauge on this water tells enough, so mostly from what rivers nearby carry for their land. At gauges hidden to test it, typically 60% off.',
};
/** At most so many gauges are listed. */
const MOST_ROWS = 6;
function flowFromCard(r: Reach, t: number): Card | null {
  const est = flowHere(t), j = r.joined;
  if (!est || !j) return null;
  const { gauges } = riversState(), flows = all('flow', t);
  const row = (index: number, where: string, share: string) => ({ name: gauges[index]!.name, note: [gauges[index]!.spot, where, Number.isFinite(flows[index]) ? formatFlow(flows[index]!) : 'no reading'].filter(Boolean).join(' · '), share, color: Number.isFinite(placesNow(t)[index]) ? placeColour(placesNow(t)[index]!) : UNKNOWN });
  const by = (a: number, b: number) => (flows[b] || 0) - (flows[a] || 0);
  const rows = [
    ...(j.below ? [row(j.below.index, `${formatDistance(j.below.km, undefined, true)} down`, 'Below')] : []),
    ...[...j.above].sort((a, b) => by(a.index, b.index)).map((g) => row(g.index, `${formatDistance(g.km, undefined, true)} up`, 'Above')),
    ...[...j.beside].sort(by).map((i) => row(i, 'joins further down', 'Other branch')),
  ], more = rows.length - MOST_ROWS;
  if (!rows.length) return null;
  return {
    kind: 'shares', title: 'Flow worked out from', meta: est.hi / est.flow <= ROUGH ? `${aboutFlow(est.flow)} ${flowUnit()}` : likely(est), rows: rows.slice(0, MOST_ROWS),
    note: `${more > 0 ? `And ${more} smaller. ` : ''}${WAYS[est.way]} Eight times in ten the real flow is within ${likely(est)}. ${formatArea(r.area)} drains here. Dams and diversions are not known to it.`,
  };
}

function sharesCard(r: Reach, t: number): Card {
  const st = riversState(), places = placesNow(t), whole = r.gauges.reduce((s, g) => s + g.share, 0);
  return {
    kind: 'shares', title: 'High or low, from these gauges', meta: 'share',
    rows: r.gauges.flatMap((s) => {
      const g = st.gauges[s.index], line = st.lines[s.index], p = places[s.index]!;
      if (!g || !line || !Number.isFinite(p)) return [];
      const q = lineAt(line, 'flow', t);
      return [{ name: g.name, note: `${g.spot ? `${g.spot[0]!.toUpperCase()}${g.spot.slice(1)} · ` : ''}${placeWord(p)}${Number.isFinite(q) ? ` · ${formatFlow(q)}` : ''}`, share: `${Math.round((100 * s.share) / whole)}%`, color: placeColour(p) }];
    }),
    note: 'The gauges nearest in distance and in size. Tested at gauges as if they had none: the right one of five classes 64 times in 100, and within one class 96 times.',
  };
}

/** Where a province issues its flood warnings. */
const FLOODS: Record<string, { href: string; note: string }> = {
  BC: { href: 'https://bcrfc.env.gov.bc.ca/warnings/index.htm', note: 'BC River Forecast Centre, as issued' },
  AB: { href: 'https://rivers.alberta.ca/', note: 'Alberta River Basins, as issued' },
};

function details(ctx: DetailContext): Card[] {
  const st = riversState(), h = here(), r = reachHere(), t = ctx.cursor.getTime();
  if (!st.pin) return [{ kind: 'status', icon: 'info', text: st.problem ?? 'Still loading.' }];
  const out: (Card | null)[] = [rapidsCard(ctx)];
  if (h) {
    out.push(flowCard(h, ctx), yearCard(h, t), feedCard(h, t), aroundCard(h, ctx));
    if (!h.gauge.pct) out.push({ kind: 'status', icon: 'info', text: 'No long record of flow here', note: 'It takes two years of daily readings to say what is high for a river.' });
  } else if (r) out.push(...(st.lines.length ? [flowFromCard(r, t), sharesCard(r, t)] : st.problem ? [] : [{ kind: 'status', icon: 'info', text: 'Still loading.' } as const]));
  else out.push({ kind: 'status', icon: 'info', text: waiting() === '…' ? 'Still loading.' : st.pin.failed ? 'River lines did not load' : 'No river that drains 30 km² or more close to the pin', note: 'Rivers are drawn in Canada and the US, up to 160 km from a gauge. Outside BC the smaller streams are left out.' });
  if (st.problem) out.push({ kind: 'status', icon: 'info', text: st.problem });
  const prov = province() ?? (areaContains(BC, st.pin.lon, st.pin.lat) ? 'BC' : ''), flood = FLOODS[prov] ?? (isState(prov) ? { href: `https://water.noaa.gov/${h?.gauge.lid ? `gauges/${h.gauge.lid.toLowerCase()}` : ''}`, note: 'US National Weather Service, as issued' } : undefined);
  if (flood) out.push({ kind: 'link', text: 'Flood warnings', ...flood });
  return out.filter((c) => c !== null);
}

function legend(doc: Document): HTMLElement {
  const change = changing(), root = doc.createElement('div');
  root.className = 'legend legend-scale';
  const unit = doc.createElement('span'), track = doc.createElement('span'), strip = doc.createElement('span'), ticks = doc.createElement('span');
  unit.className = 'legend-unit'; unit.textContent = change ? 'Flow, next 24 h' : 'For each river';
  track.className = 'legend-track'; strip.className = 'legend-bar legend-bar-wide'; ticks.className = 'legend-ticks';
  strip.style.background = change ? changeGradient() : placeGradient();
  const named: [number, string][] = change ? [[0, '−50%'], [3 / 7, '0'], [6 / 7, '+100%']] : [[0.2, 'Low'], [0.4, 'Usual'], [0.6, 'High'], [0.9, 'Record']];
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
  const st = riversState(), h = here(), now = new Date();
  if (!h) return ['Estimated: no gauge stands here. Flow comes from the gauges along the same water where there are any, high or low from the nearest in distance and size.', 'Not a measurement, and no level in metres. Look at the river itself before going on it.'];
  const us = isState(h.gauge.prov), read = st.read ?? (Number.isFinite(h.line.read) ? h.line.read * HOUR : null);
  return [
    `Gauge ${h.gauge.id}, ${us ? 'US Geological Survey' : 'Water Survey of Canada'}${read ? ` · read ${formatMinutesAgo(new Date(read), now)}` : ''}. Live readings, not yet checked.`,
    h.line.issued ? `Forecast: ${us ? 'US National Weather Service' : 'BC River Forecast Centre (CLEVER)'}, issued ${formatAxisTime(new Date(h.line.issued))}, set to meet the last reading. Big storms can rise much higher.` : 'No forecast for this gauge.',
    'Depth is the level above where the river would stop flowing at the gauge.',
  ];
}

export const rivers: LayerSlots = {
  id: 'rivers',
  title: 'Rivers',
  menu: { group: 'water', place: 1 },
  swatches: [placeGradient(), changeGradient()],
  method,
  methodSources: sources,
  pinNeeds: [],
  saveNeeds: [],
  onlineOnly: true,
  ownData: true,
  ownHours: true,
  mapSwitch: 'shown',
  lookback: 0.36,
  chartLabel: 'Water level across the window. Drag to move through time.',
  legend,
  scale: () => (changing() ? { bars: [changeGradient()], low: '−50%', high: '+200%' } : { bars: [placeGradient()], low: 'Lowest', high: 'Highest' }),
  readout: () => readout(),
  summary: () => ({ kind: 'whole', lines: [readout().value], label: '' }),
  // The shell draws the bars; with none to draw, its status line says why.
  drawChart: (ctx, w, h) => ctx.clearRect(0, 0, w, h),
  hero: () => hero(),
  facts: () => facts(),
  bars: (_pin, start, end, binHours) => bars(start, end, binHours),
  hours: () => { const h = here(); return h && Number.isFinite(h.line.end) ? { from: new Date(h.line.from * HOUR), to: new Date(h.line.end * HOUR) } : null; },
  details,
  inView: () => null,
  footer,
  settings,
  settingsNote: 'Level is how high each river is against its own record. Change is what its flow does over the next 24 hours.',
};
