// The Clouds layer (Kaden, Dec 22 2026; the Round 10 board): where the clouds
// are for the hour under the cursor, how high, how thick and of what likely
// kind, worked out from the forecast's humidity by height. Fills the
// template's slots from what the app holds (core/clouds/state); never sees a
// provider. The map's drawing is render/effects/cloud-volume-layer.ts.
import { CLOUD_COLORS, coverAtHeight, decksOf, FORM, skyWord, split, type Deck } from '../../core/clouds/clouds';
import { isSide, type Side } from '../../core/clouds/slice';
import { cloudState, hoursInCloud, pinSkies, skyIndexAt, type PinSky } from '../../core/clouds/state';
import { ALONG_BIN_M, stretches } from '../../core/routes/along';
import type { RouteInUse } from '../../core/routes/weather';
import { timeBins } from '../../core/time/bins';
import { hoursKnown } from '../../core/time/window';
import { formatDistance, formatElevation, formatElevationNumber, formatPercent, formatTimeRange } from '../../core/units/format';
import type { AlongChart, Bars, Card, DetailContext, Fact, Hero, LayerSlots, Picker, Readout, Setting, WindowSummary } from '../contract';
import { method, sources } from './method';

export const id = 'clouds';

export const SETTINGS: Setting[] = [
  // Kaden, Dec 22 2026: under heavy cloud the ground must still be readable. The same switch as the button beside the map.
  { key: 'through', title: 'See through the clouds', kind: 'toggle', default: false },
  // Kaden, Dec 25 2026: "select a direction like E to W or N to S or NE to SW". The same choice as the button on the Side view.
  { key: 'side', title: 'Side view direction', kind: 'segmented', options: [{ value: 'ew', label: 'E–W' }, { value: 'ns', label: 'N–S' }, { value: 'nesw', label: 'NE–SW' }, { value: 'nwse', label: 'NW–SE' }], default: 'ew' },
];

/** Each direction's name, and its two ends as the picture runs. */
const SIDE_NAMES: Record<Side, { label: string; left: string; right: string; looking: string }> = {
  ew: { label: 'East–west', left: 'West', right: 'East', looking: 'north' },
  ns: { label: 'North–south', left: 'North', right: 'South', looking: 'east' },
  nesw: { label: 'Northeast–southwest', left: 'Southwest', right: 'Northeast', looking: 'northwest' },
  nwse: { label: 'Northwest–southeast', left: 'Northwest', right: 'Southeast', looking: 'northeast' },
};
const sidePicker = (v: unknown): Picker => {
  const side = isSide(v) ? v : 'ew';
  return {
    key: 'side', title: 'Side view direction', value: side, label: SIDE_NAMES[side].label,
    options: (Object.keys(SIDE_NAMES) as Side[]).map((k) => ({ value: k, label: SIDE_NAMES[k].label, note: `${SIDE_NAMES[k].left} on the left · looking ${SIDE_NAMES[k].looking}` })),
    note: 'The picture is cut through the pin in this direction.',
  };
};

/** Heights are said to the nearest 100 m: the base is not known better than that. */
const round = (z: number) => Math.round(z / 100) * 100;
const range = (d: Pick<Deck, 'base' | 'top'>) => (round(d.base) === round(d.top) ? `About ${formatElevation(round(d.base))}` : `${formatElevationNumber(round(d.base))} to ${formatElevation(round(d.top))}`);
/** Thickness in words: high cloud under 700 m is just thin. */
const thick = (d: Deck) => (d.base >= 6000 && d.top - d.base < 700 ? 'thin' : formatElevation(Math.max(100, round(d.top - d.base))));

/** The pictures' height, and how many heights they are sampled at. */
const PICTURE_TOP = 10_000;
const SAMPLES = 50;
const sampled = (column: Parameters<typeof coverAtHeight>[0]) => Array.from({ length: SAMPLES }, (_, k) => {
  const c = coverAtHeight(column, ((k + 0.5) / SAMPLES) * PICTURE_TOP);
  return Number.isFinite(c) ? c : 0;
});

function now(): { skies: PinSky[]; sky: PinSky | null } {
  const skies = pinSkies();
  return { skies, sky: skies[skyIndexAt(skies, cloudState().cursor)] ?? null };
}

function legend(doc: Document): HTMLElement {
  const box = doc.createElement('div');
  box.className = 'legend legend-clouds';
  const add = (color: string, text: string) => {
    const item = doc.createElement('span');
    item.className = 'bars-key-item';
    const dot = doc.createElement('i');
    dot.style.background = color;
    item.append(dot, text);
    box.append(item);
  };
  add(CLOUD_COLORS.low, 'Thick cloud');
  add(CLOUD_COLORS.high, 'Thin or high');
  return box;
}

function readout(): Readout {
  const { sky } = now();
  const s = cloudState();
  if (!sky) return { value: s.problem ?? (s.air ? '–' : '…') };
  const low = sky.decks[0];
  return {
    value: sky.pinInCloud ? 'In cloud' : skyWord(sky.cover.total),
    note: sky.pinInCloud && low ? `up to ${formatElevation(round(low.top))}` : low ? `cloud from ${formatElevation(round(low.base))}` : undefined,
  };
}

function summary(start: Date, end: Date): WindowSummary {
  const skies = pinSkies().filter((x) => x.time >= start && x.time <= end);
  if (!skies.length) return { kind: 'whole', lines: [cloudState().problem ?? '…'], label: '' };
  const mean = skies.reduce((s, x) => s + x.cover.total, 0) / skies.length;
  return { kind: 'whole', lines: [`${formatPercent(mean * 100)} of the sky covered`], label: formatTimeRange(skies[0]!.time, skies[skies.length - 1]!.time) };
}

function bars(start: Date, end: Date, binHours: number): Bars | null {
  const skies = pinSkies();
  if (!skies.length) return null;
  const { low, mid, high, inCloud } = CLOUD_COLORS;
  // The steps' own hours: a step stands for the hours that start at it, and a bin holds those starting inside it.
  const starts = skies.map((s) => new Date(s.time.getTime() + 1));
  const bins = timeBins(starts, start, end, binHours).flatMap((b) => {
    // A step longer than the bar still fills it.
    const idx = b.idx.length ? b.idx : [skyIndexAt(skies, b.start)].filter((i) => i >= 0);
    if (!idx.length) return [];
    const mean = (f: (s: PinSky) => number) => idx.reduce((s, i) => s + f(skies[i]!), 0) / idx.length;
    const parts = [0, 1, 2].map((k) => mean((s) => split(s.cover)[k]!));
    const total = mean((s) => s.cover.total);
    return [{
      start: b.start, end: b.end, lo: 0, hi: total < 0.01 ? 0 : total, label: String(Math.round(total * 100)), colorLo: low, colorHi: high,
      parts: [low, mid, high].map((color, k) => ({ color, size: parts[k]! })),
      strip: mean((s) => (s.pinInCloud ? 1 : 0)),
    }];
  });
  if (!bins.length) return null;
  return {
    bins, min: 0, max: 1, stripColor: inCloud,
    key: [{ color: low, text: 'Low' }, { color: mid, text: 'Middle' }, { color: high, text: 'High' }, { color: inCloud, text: 'Pin in cloud', strip: true }],
    caption: `Each bar: ${binHours} h, % of the sky covered, split by height`,
  };
}

/** Without bars yet: why, in words. */
function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = getComputedStyle(ctx.canvas).getPropertyValue('--ink-2').trim();
  ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cloudState().problem ?? 'Working out the clouds at the pin…', w / 2, h / 2);
}

/** The hours the pin has clouds for. */
function hours(): { from: Date; to: Date } | null {
  const { times } = cloudState().air ?? { times: [] };
  return times.length ? { from: times[0]!, to: times[times.length - 1]! } : null;
}

function hero(): Hero | null {
  const { sky } = now();
  if (!sky) return null;
  return { value: String(Math.round(sky.cover.total * 100)), unit: '%', chip: { text: skyWord(sky.cover.total), color: sky.cover.total < 0.06 ? 'var(--ink-2)' : CLOUD_COLORS.low } };
}

function facts(): Fact[] {
  const { skies, sky } = now();
  const t = cloudState().cursor;
  if (!sky || !t) return [];
  const h = hoursInCloud(skies, t, 24), reach = hoursKnown(skies.map((s) => s.time), () => true, sky.time.getTime());
  return [
    { label: 'Lowest cloud', value: sky.decks[0] ? range(sky.decks[0]) : 'None' },
    { label: `Pin in cloud, next ${reach || 24} h`, value: h === 1 ? '1 hour' : `${h} hours` },
  ];
}

/** Each cloud along the slice once: its widest stretch gets the name. */
function sliceLabels(columns: readonly Deck[][]): { at: number; height: number; name: string; note: string }[] {
  const runs: { kind: string; from: number; to: number; mid: number; thick: number }[] = [];
  columns.forEach((decks, i) => {
    for (const d of decks) {
      const mid = (d.base + d.top) / 2;
      const last = runs.find((r) => r.kind === d.kind && r.to >= i - 2 && Math.abs(r.mid - mid) < 1200);
      if (last) { last.to = i; last.mid = mid; last.thick = Math.max(last.thick, d.top - d.base); } else runs.push({ kind: d.kind, from: i, to: i, mid, thick: d.top - d.base });
    }
  });
  const picked: typeof runs = [];
  for (const r of runs.sort((a, b) => b.to - b.from - (a.to - a.from))) {
    const at = (r.from + r.to) / 2 / columns.length;
    // Names keep clear of each other.
    if (picked.length < 4 && !picked.some((p) => p.kind === r.kind || (Math.abs(p.mid - r.mid) < 900 && Math.abs((p.from + p.to) / 2 / columns.length - at) < 0.35))) picked.push(r);
  }
  return picked.map((r) => ({ at: (r.from + r.to + 1) / 2 / columns.length, height: r.mid, name: r.kind, note: r.mid > 6000 && r.thick < 700 ? 'thin' : `${formatElevation(Math.max(100, round(r.thick)))} thick` }));
}

function details(ctx: DetailContext): Card[] {
  const s = cloudState();
  const { sky } = now();
  if (!s.pin) return [{ kind: 'status', icon: 'info', text: 'Place a pin to see the clouds over it' }];
  if (!s.air) return [{ kind: 'status', icon: 'info', text: s.problem ?? 'Working out the clouds at the pin…' }];
  const pin = s.pin.elevation;
  const cards: Card[] = [];
  const from = ctx.start.getTime() - 6 * 3_600_000, to = ctx.end.getTime() + 6 * 3_600_000;
  const steps = s.air.times.flatMap((time, i) => (time.getTime() >= from && time.getTime() <= to ? [{ time, hours: s.air!.stepHours[i]!, cover: sampled(s.air!.columns[i]!) }] : []));
  if (steps.length) cards.push({ kind: 'cloud-heights', title: 'Cloud heights', start: ctx.start, end: ctx.end, cursor: ctx.cursor, top: PICTURE_TOP, steps, pin });
  if (s.slice && sky) {
    const { side, columns, ground, halfKm, waiting } = s.slice;
    const over = (i: number) => (ground ? Math.max(0, ground[Math.round((i / Math.max(1, columns.length - 1)) * (ground.length - 1))]!) : 0);
    const far = formatDistance(halfKm, undefined, true);
    cards.push({
      kind: 'cloud-side', title: waiting ? 'Side view · loading this hour…' : 'Side view', top: PICTURE_TOP, columns: columns.map(sampled), ground, pin,
      labels: sliceLabels(columns.map((c, i) => decksOf(c, over(i)))), ends: [`${SIDE_NAMES[side].left}, ${far}`, 'through the pin', `${SIDE_NAMES[side].right}, ${far}`],
      direction: `from ${SIDE_NAMES[side].left.toLowerCase()} to ${SIDE_NAMES[side].right.toLowerCase()}`, picker: sidePicker(ctx.settings.side),
    });
  }
  if (!sky) cards.push({ kind: 'status', icon: 'info', text: 'No clouds are forecast for this hour: it is outside the model’s hours' });
  else cards.push({
    kind: 'cloud-list', title: 'Clouds here now', empty: 'No cloud over the pin at this hour',
    rows: [...sky.decks].reverse().map((d) => ({ name: d.kind, form: FORM[d.kind], heights: range(d), cover: formatPercent(d.cover * 100), thickness: thick(d) })),
  });
  return cards;
}

function inView(): string | null {
  const s = cloudState();
  if (!s.view) return null;
  if (s.view.lowest === null) return 'In view: no cloud at this hour';
  return `In view: cloud over ${formatPercent(s.view.covered * 100)} of the map, lowest from ${formatElevation(round(s.view.lowest))}`;
}

function footer(): string[] {
  const s = cloudState();
  return [...(s.source ? [`Clouds from ${s.source.label}’s humidity by height · ${s.source.gridKm} km`] : []), 'Single clouds’ outlines are a pattern, not a forecast'];
}

/** Names along the route are given afresh every this many stretches: about what the card shows at once. */
const NAMED_EVERY = 12;

/**
 * Along the route, drawn like the side view (Kaden, Dec 25 2026): the clouds over the ground the route crosses,
 * each stretch at the hour the walker is there, and the stretches where the walker is inside a cloud.
 */
function along(route: RouteInUse): AlongChart | null {
  const s = cloudState();
  if (!s.air) return null;
  const { air } = s, skies = pinSkies();
  const indexAt = (p: RouteInUse['points'][number]) => skyIndexAt(skies, p.t);
  const covers = new Map<number, number[]>();
  const coverOf = (i: number) => { let c = covers.get(i); if (!c) covers.set(i, c = sampled(air.columns[i]!)); return c; };
  let inside = 0, n = 0;
  const parts = stretches(route).map((x) => {
    const all = x.points.flatMap((p) => { const i = indexAt(p); return i < 0 ? [] : [{ p, decks: decksOf(air.columns[i]!, p.e) }]; });
    const within = all.filter(({ p, decks: [d] }) => d && d.base <= p.e + 1 && d.cover >= 0.5).length;
    inside += within; n += all.length;
    const middle = x.points[Math.floor(x.points.length / 2)]!, i = indexAt(middle);
    return { from: x.from, to: x.to, i, decks: i < 0 ? [] : decksOf(air.columns[i]!, middle.e), color: within * 2 > all.length ? CLOUD_COLORS.inCloud : undefined };
  });
  if (!n) return null;
  const labels: NonNullable<AlongChart['sky']>['labels'] = [];
  for (let k = 0; k < parts.length; k += NAMED_EVERY) {
    const some = parts.slice(k, k + NAMED_EVERY), from = some[0]!.from, to = some.at(-1)!.to;
    for (const { at, ...l } of sliceLabels(some.map((x) => x.decks))) {
      const d = from + at * (to - from);
      // A cloud that runs on from the stretches before is not named again beside its last name.
      if (!labels.some((o) => o.name === l.name && d - o.d < (NAMED_EVERY / 2) * ALONG_BIN_M)) labels.push({ ...l, d });
    }
  }
  return {
    value: inside ? `In cloud for ${formatPercent((inside / n) * 100)} of the route` : 'Below or between the clouds',
    bars: parts.map(({ from, to, color }) => ({ from, to, label: '', color })),
    sky: { top: PICTURE_TOP, columns: parts.map((x) => ({ d: (x.from + x.to) / 2, cover: x.i < 0 ? null : coverOf(x.i) })), labels },
    caption: 'The clouds forecast at the pin, for the hour you are at each place · yellow ground = you are in cloud',
  };
}

export const clouds: LayerSlots = {
  id,
  title: 'Clouds',
  menu: { group: 'weather', place: 5 },
  ownData: true,
  picksModel: true,
  ownWater: true,
  method,
  methodSources: sources,
  swatches: [`linear-gradient(135deg, ${CLOUD_COLORS.high}, ${CLOUD_COLORS.low})`],
  pinNeeds: [],
  saveNeeds: [],
  onlineOnly: true,
  chartLabel: 'Share of the sky covered by cloud at the pin, in bars split into low, middle and high cloud, with the hours the pin is in cloud marked under them. Drag to move through time.',
  legend,
  scale: () => ({ bars: [`linear-gradient(90deg, ${CLOUD_COLORS.high}, ${CLOUD_COLORS.low})`], low: 'Thin', high: 'Thick' }),
  readout: () => readout(),
  summary: (_pin, start, _cursor, end) => summary(start, end),
  drawChart: (ctx, w, h) => drawChart(ctx, w, h),
  bars: (_pin, start, end, binHours) => bars(start, end, binHours),
  hours: () => hours(),
  hero: () => hero(),
  facts: () => facts(),
  binOptions: [1, 3, 6],
  details,
  along: (_pin, route) => along(route),
  inView: () => inView(),
  footer: () => footer(),
  settings: SETTINGS,
  settingsNote: 'The clouds are worked out from the forecast’s humidity at 19 heights: where the air is close to saturated, there is cloud. The round button beside the map does the same as the switch: in the leaning 3D view it clears a round space around you, at least 2.5 km and from higher up a little past the nearest ground on screen, and cuts the clouds behind it upright, so the ground can be read and the clouds’ heights show. Looking straight down it turns them into a faint veil with their edges drawn. The clouds need a connection.',
};
