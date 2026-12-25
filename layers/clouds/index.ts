// The Clouds layer (Kaden, Dec 22 2026; the Round 10 board): where the clouds
// are for the hour under the cursor, how high, how thick and of what likely
// kind, worked out from the forecast's humidity by height. Fills the
// template's slots from what the app holds (core/clouds/state); never sees a
// provider. The map's drawing is render/effects/cloud-volume-layer.ts.
import { CLOUD_COLORS, coverAtHeight, decksOf, FORM, skyWord, split, type Deck } from '../../core/clouds/clouds';
import { cloudState, hoursInCloud, pinSkies, skyIndexAt, type PinSky } from '../../core/clouds/state';
import { stretches } from '../../core/routes/along';
import type { RouteInUse } from '../../core/routes/weather';
import { timeBins } from '../../core/time/bins';
import { formatDistance, formatElevation, formatElevationNumber, formatPercent, formatTimeRange } from '../../core/units/format';
import type { AlongChart, Bars, Card, DetailContext, Fact, Hero, LayerSlots, Readout, Setting, WindowSummary } from '../contract';
import { method, sources } from './method';

export const id = 'clouds';

export const SETTINGS: Setting[] = [
  // Kaden, Dec 22 2026: under heavy cloud the ground must still be readable. The same switch as the button beside the map.
  { key: 'through', title: 'See through the clouds', kind: 'toggle', default: false },
];

/** Heights are said to the nearest 100 m: the base is not known better than that. */
const round = (z: number) => Math.round(z / 100) * 100;
const range = (d: Pick<Deck, 'base' | 'top'>) => `${formatElevationNumber(round(d.base))} to ${formatElevation(round(d.top))}`;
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
  const h = hoursInCloud(skies, t, 24);
  return [
    { label: 'Lowest cloud', value: sky.decks[0] ? range(sky.decks[0]) : 'None' },
    { label: 'Pin in cloud, next 24 h', value: h === 1 ? '1 hour' : `${h} hours` },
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
    const { columns, ground, halfKm } = s.slice;
    const over = (i: number) => (ground ? Math.max(0, ground[Math.round((i / Math.max(1, columns.length - 1)) * (ground.length - 1))]!) : 0);
    const far = formatDistance(halfKm, undefined, true);
    cards.push({
      kind: 'cloud-side', title: 'Side view', top: PICTURE_TOP, columns: columns.map(sampled), ground, pin,
      labels: sliceLabels(columns.map((c, i) => decksOf(c, over(i)))), ends: [`West, ${far}`, 'through the pin', `East, ${far}`],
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

/** Along the route: the lowest cloud above the walker, and where the walker is inside it. */
function along(route: RouteInUse): AlongChart | null {
  const s = cloudState();
  if (!s.air) return null;
  const skyAt = (p: RouteInUse['points'][number]) => {
    const i = skyIndexAt(pinSkies(), p.t);
    return i < 0 ? null : decksOf(s.air!.columns[i]!, p.e);
  };
  let inside = 0, n = 0;
  const bars = stretches(route).map((x) => {
    const all = x.points.map(skyAt).filter((d): d is Deck[] => d !== null);
    const within = all.filter((d, k) => d[0] && d[0].base <= x.points[k]!.e + 1 && d[0].cover >= 0.5).length;
    inside += within; n += all.length;
    const cover = all.length ? Math.max(...all.map((d) => 1 - d.reduce((c, y) => c * (1 - y.cover), 1))) : NaN;
    const color = within * 2 > all.length ? CLOUD_COLORS.inCloud : cover >= 0.05 ? CLOUD_COLORS.mid : undefined;
    return { from: x.from, to: x.to, label: Number.isFinite(cover) ? String(Math.round(cover * 100)) : '', color };
  });
  if (!n) return null;
  return {
    value: inside ? `In cloud for ${formatPercent((inside / n) * 100)} of the route` : 'Below or between the clouds',
    bars,
    caption: '% of the sky covered when you are there · yellow = you are in cloud',
  };
}

export const clouds: LayerSlots = {
  id,
  title: 'Clouds',
  ownData: true,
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
  settingsNote: 'The clouds are worked out from the forecast’s humidity at 19 heights: where the air is close to saturated, there is cloud. The round button beside the map does the same as the switch: in the leaning 3D view it clears a round space from you to a little past the middle of the map and cuts the clouds behind it upright, so the ground can be read and the clouds’ heights show. Looking straight down it turns them into a faint veil with their edges drawn. The clouds need a connection.',
};
