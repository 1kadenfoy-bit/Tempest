// Scratch, for the mockup only: the Waves layer, read from files made ahead of time (public/waves).
import type { Bars, Bin, Card, DetailContext, LayerSlots, PinData, Readout } from '../contract';
import { timeBins } from '../../core/time/bins';
export const STOPS: [number, string][] = [[0, '#E4F3F4'], [0.15, '#C2E6EC'], [0.5, '#8FCFE6'], [1, '#5FAEE3'], [2, '#3C82D6'], [3, '#3459BF'], [4, '#4A3FAE'], [6, '#7A35A8'], [8, '#AB3192'], [12, '#D94A78']];
const hex = (c: string) => [1, 3, 5].map((o) => parseInt(c.slice(o, o + 2), 16));
export function rgbOf(v: number): number[] {
  if (v >= 12) return hex(STOPS.at(-1)![1]);
  const i = Math.max(1, STOPS.findIndex(([s]) => v < s)), a = STOPS[i - 1]!, b = STOPS[i]!, t = (v - a[0]) / (b[0] - a[0]), p = hex(a[1]), q = hex(b[1]);
  return p.map((x, k) => Math.round(x + (q[k]! - x) * t));
}
export const colorOf = (v: number) => `#${rgbOf(Math.max(0, v)).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
export const gradient = () => `linear-gradient(90deg, ${STOPS.map(([, c], i) => `${c} ${(i / (STOPS.length - 1)) * 100}%`).join(', ')})`;
type Site = Record<string, number[]>;
export const D: { t0: number; m0: number; sea: Record<string, { lat: number; lon: number; v: Site }>; buoy: [string, number, number][]; wind: number[][]; lake: Record<string, { lat: number; lon: number; v: number[][]; wind: number[][]; rose: number[] }>; at: 'sea' | 'lake'; cursor: number; shown: string; ready: boolean } = { t0: 0, m0: 0, sea: {}, buoy: [], wind: [], lake: {}, at: 'sea', cursor: 0, shown: 'all', ready: false };
const H = 3_600_000;
/** Wind waves: the bar's own colour, paler. */
export const pale = (v: number) => `#${rgbOf(v).map((x) => Math.round(x + (255 - x) * 0.58).toString(16).padStart(2, '0')).join('')}`;
const f1 = (v: number) => v.toFixed(1), cur = () => D.cursor;
const pos = (v: number | undefined) => (v !== undefined && v > 0 ? v : 0);
/** Everything at a place and an hour. */
export function at(t: number, site = 'pin') {
  if (!D.ready) return null;
  if (D.at === 'lake') {
    const i = Math.round((t - D.m0) / H), r = D.lake[site]!.v[i]; if (!r) return null;
    return { h: r[0]!, tp: r[1]!, d: r[2]!, parts: [{ name: 'Wind waves', h: r[0]!, t: r[1]!, d: r[2]!, far: false }], hours: r[3]!, fetch: r[4]!, wind: r[5]! * 3.6 };
  }
  const i = Math.round((t - D.t0) / H), v = D.sea[site]!.v; if (v.h![i] === undefined) return null;
  const parts = [['Swell', 's1', 't1', 'd1'], ['Second swell', 's2', 't2', 'd2'], ['Wind waves', 'ws', 'tw', 'dw']].map(([name, a, b, c]) => ({ name: name!, h: pos(v[a!]![i]), t: v[b!]![i]!, d: v[c!]![i]!, far: a !== 'ws' })).filter((p) => p.h > 0.1);
  return { h: v.h![i]!, tp: v.tp![i]!, d: v.d![i]!, parts, hours: 0, fetch: 0, wind: 0 };
}
const compass = (d: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8]!;
const words: Record<string, string> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
export const shownH = (x: NonNullable<ReturnType<typeof at>>) => (D.shown === 'swell' ? Math.hypot(...x.parts.filter((p) => p.far).map((p) => p.h), 0) : x.h);
const big = (h: number) => f1(h * 1.5);
/** Every hour of a stretch with a forecast. */
function hours(a: number, b: number, site = 'pin') { const out = []; for (let t = Math.ceil(a / H) * H; t < b; t += H) { const x = at(t, site); if (x) out.push(x); } return out; }
const mean = (l: number[]) => l.reduce((s, x) => s + x, 0) / l.length;
const dirMean = (l: { d: number; h: number }[]) => (Math.atan2(l.reduce((s, x) => s + Math.sin((x.d * Math.PI) / 180) * x.h, 0), l.reduce((s, x) => s + Math.cos((x.d * Math.PI) / 180) * x.h, 0)) * 180) / Math.PI;
function bars(_p: PinData, start: Date, end: Date, binHours: number): Bars | null {
  if (!D.ready) return null;
  const arrows: number[] = [];
  const bins = timeBins([], start, end, binHours).map((b): Bin => {
    const l = hours(b.start.getTime(), b.end.getTime());
    if (l.length < Math.min(2, binHours)) { arrows.push(NaN); return { start: b.start, end: b.end, lo: NaN, hi: NaN, label: '', colorLo: '', colorHi: '' }; }
    const h = mean(l.map(shownH)); arrows.push((dirMean(l) + 360) % 360);
    const far = mean(l.map((x) => x.parts.filter((p) => p.far).reduce((s, p) => s + p.h * p.h, 0))), near = mean(l.map((x) => x.parts.filter((p) => !p.far).reduce((s, p) => s + p.h * p.h, 0)));
    const share = far / Math.max(1e-6, far + near);
    return { start: b.start, end: b.end, lo: 0, hi: h, label: f1(h), colorLo: colorOf(h * 0.75), colorHi: colorOf(h), ...(D.at === 'sea' && D.shown !== 'swell' ? { parts: [{ size: h * share, color: colorOf(h) }, { size: h * (1 - share), color: pale(h) }] } : {}) };
  });
  const top = Math.max(...bins.map((b) => (Number.isFinite(b.hi) ? b.hi : 0)));
  return { bins, min: 0, max: Math.max(top * 1.05, D.at === 'lake' ? 0.4 : 1), arrows, ...(D.at === 'sea' && D.shown !== 'swell' ? { key: [{ color: colorOf(4), text: 'Swell' }, { color: pale(4), text: 'Wind waves' }] } : {}), caption: `Each bar: average height over ${binHours} h, m · arrows: where they go` };
}
const G = 9.81;
/** Height of the breaking wave at a beach: each train turned onto the beach, then grown as it shoals (Komar and Gaughan 1973). */
export function surf(x: NonNullable<ReturnType<typeof at>>, faces: number) {
  let e = 0; for (const p of x.parts) { const a = Math.cos(((p.d - faces) * Math.PI) / 180); if (a <= 0.05) continue; e += (0.39 * G ** 0.2 * (p.t * p.h * p.h * a) ** 0.4) ** 2; } return Math.sqrt(e);
}
const BEACHES: [string, number][] = [['Chesterman', 228], ['Cox Bay', 268], ['Long Beach', 245], ['Florencia', 215]];
const ROWS = [5, 7, 9, 11, 13, 15, 17];
function details(ctx: DetailContext): Card[] {
  const x = at(cur()); if (!x) return [];
  const bh = ctx.binHours ?? 3, bins = timeBins([], ctx.start, ctx.end, bh), times = bins.map((b) => b.start), out: Card[] = [];
  const legend = { gradient: gradient(), ticks: [[0, '0'], [2, '0.5'], [4, '2'], [6, '4'], [8, '8']].map(([i, text]) => ({ at: (i as number) / 9, text: text as string })), unit: 'm' };
  if (D.at === 'sea') {
    out.push({ kind: 'wave-list', title: 'The waves out there now', x } as never);
    const cells = ROWS.map((T) => bins.map((b) => {
      const l = hours(b.start.getTime(), b.end.getTime()); if (!l.length) return { color: '', text: 'No forecast' };
      const h = Math.sqrt(mean(l.map((q) => q.parts.reduce((s, p) => s + p.h * p.h * Math.exp(-(((p.t - T) / 1.5) ** 2) / 2) * 0.55, 0))));
      return { color: colorOf(h), text: `${f1(h)} m` };
    }));
    const near = ROWS.reduce((b, T, i) => (Math.abs(T - x.tp) < Math.abs(ROWS[b]! - x.tp) ? i : b), 0);
    out.push({ kind: 'height-time', title: 'By period × time', meta: 'seconds between crests', times, binHours: bh, heights: ROWS.map(() => 0), names: ROWS.map((r) => `${r} s`), cursor: ctx.cursor, cells, pinRow: near, legend });
    const surfCells = BEACHES.map(([, faces]) => bins.map((b) => { const l = hours(b.start.getTime(), b.end.getTime(), 'tof'); if (!l.length) return { color: '', text: 'No forecast' }; const h = mean(l.map((q) => surf(q, faces))); return { color: colorOf(h), text: `${f1(h)} m`, say: f1(h) }; }));
    out.push({ kind: 'surf', title: 'Surf at the beaches', x: at(cur(), 'tof'), names: BEACHES, cells: surfCells, start: ctx.start, end: ctx.end, times, binHours: bh, cursor: ctx.cursor } as never);
    out.push({ kind: 'buoy', title: 'La Perouse Bank buoy', start: ctx.start, end: ctx.end } as never);
  } else {
    out.push({ kind: 'lake-why', title: 'What makes them', x } as never);
    const names = ['South end', 'Rainbow Falls', 'Long Island', 'Twenty Mile Bay', 'North arm'], short = ['South', 'Rainbow', 'Long Is.', '20 Mile', 'North'];
    out.push({ kind: 'height-time', title: 'Down the lake × time', meta: 'tap a cell', times, binHours: bh, heights: names.map(() => 0), names: short, cursor: ctx.cursor, pinRow: -1, legend,
      cells: names.map((n) => bins.map((b) => { const l = hours(b.start.getTime(), b.end.getTime(), n); if (!l.length) return { color: '', text: 'No forecast' }; const h = mean(l.map((q) => q.h)); return { color: colorOf(h), text: `${h.toFixed(2)} m` }; })),
      arrows: names.map((n) => bins.map((b) => { const l = hours(b.start.getTime(), b.end.getTime(), n); return l.length ? (dirMean(l) + 360) % 360 : NaN; })) });
    out.push({ kind: 'fetch', title: 'Water for the wind to cross', x, rose: D.lake.pin!.rose } as never);
  }
  return out;
}
function readout(): Readout { const x = at(cur()); if (!x) return { value: '…' }; const h = shownH(x); return { value: `${f1(h)} m`, note: `${Math.round(x.tp)} s`, color: colorOf(h) }; }
const method: LayerSlots['method'] = [
  { title: 'Height', when: 'oceans and the Great Lakes', equations: [String.raw`H = \sqrt{H_{swell}^2 + H_{second}^2 + H_{wind}^2}`, String.raw`H_{biggest} \approx 1.5\,H`],
    terms: [{ symbol: 'H', meaning: 'the average of the highest third of the waves, as every forecast gives it' }, { symbol: 'H_{swell}', meaning: 'waves from storms far away' }, { symbol: 'H_{wind}', meaning: 'waves the wind makes here' }],
    note: 'Straight from the wave model. The 1.5 is what 13 BC buoys measured over 20 minutes this December. Over hours, one wave can reach twice the height.' },
  { title: 'Lakes and inlets', when: 'where no wave model reaches', equations: [String.raw`u_* = U\sqrt{0.001\,(1.1 + 0.035\,U)}`, String.raw`H = 0.0413\,\frac{u_*^2}{g}\sqrt{\frac{g\,X}{u_*^2}}`, String.raw`X = \min\left(X_{shore},\; 0.00523\,\frac{u_*^2}{g}\left(\frac{g\,t}{u_*}\right)^{1.5}\right)`],
    terms: [{ symbol: 'U', meaning: 'wind 10 m over the water (HRDPS)' }, { symbol: 'X_{shore}', meaning: 'open water between here and the shore the wind comes from' }, { symbol: 't', meaning: 'how long the wind has held' }, { symbol: 'g', meaning: 'gravity' }],
    note: 'The wind needs distance and time. Whichever is short sets the height. Shallow water (less than half a wavelength) lowers it further.' },
  { title: 'Surf at a beach', equations: [String.raw`H_b = 0.39\,g^{1/5}\left(T\,H^2\cos\theta\right)^{2/5}`], terms: [{ symbol: 'H_b', meaning: 'height where the wave first breaks' }, { symbol: 'T', meaning: 'seconds between crests' }, { symbol: String.raw`\theta`, meaning: 'angle between the waves and the way the beach faces' }],
    note: 'A long period makes the same height break bigger. Sandbars, reefs and the tide change it from there.' },
];
export const waves: LayerSlots = {
  method, methodSources: ['Coastal Engineering Manual, Part II-2 (US Army Corps of Engineers)', 'Komar and Gaughan 1973, breaker height', 'Environment and Climate Change Canada, RDWPS'],
  id: 'waves', title: 'Waves', swatches: [gradient()], pinNeeds: [], saveNeeds: [], onlineOnly: true, ownData: true, ownFill: true, mapSwitch: 'shown', lookback: 0.24,
  settings: [{ key: 'shown', title: 'Map shows', kind: 'segmented', default: 'all', options: [{ value: 'all', label: 'All' }, { value: 'swell', label: 'Swell' }] }],
  chartLabel: 'Wave height across the window. Drag to move through time.',
  legend: (doc) => { const r = doc.createElement('div'); r.className = 'legend legend-scale'; r.innerHTML = `<span class="legend-unit">m</span><span class="legend-track"><span class="legend-bar legend-bar-wide" style="background:${gradient()}"></span><span class="legend-ticks">${[[0, '0'], [2, '0.5'], [3, '1'], [5, '3'], [7, '6'], [9, '12+']].map(([i, t]) => `<span style="--at:${((i as number) / 9) * 100}%">${t}</span>`).join('')}</span></span>`; return r; },
  scale: () => ({ bars: [gradient()], low: '0', high: '12+ m' }),
  readout: () => readout(),
  summary: () => ({ kind: 'whole', lines: ['…'], label: '' }),
  drawChart: (c, w, h) => c.clearRect(0, 0, w, h),
  hero: () => { const x = at(cur()); if (!x) return null; const h = shownH(x); return { value: f1(h), unit: 'm', chip: { text: `Biggest about ${big(h)} m`, color: colorOf(h * 1.5) } }; },
  facts: () => { const x = at(cur()); if (!x) return []; const s = D.shown === 'swell' ? x.parts.find((p) => p.far) : undefined, T = s?.t ?? x.tp, d = s?.d ?? x.d; return [{ label: 'Period', value: `${T < 5 ? f1(T) : Math.round(T)} s` }, { label: 'From', value: words[compass(d)]!.replace(/^./, (c) => c.toUpperCase()), downwind: d }]; },
  settingsNote: 'Swell comes from storms far away.', bars, details,
  inView: () => null,
  footer: () => (D.at === 'sea' ? ['Environment Canada wave model (RDWPS), 2.5 km · 5 AM run', 'Height is the average of the highest third of the waves.'] : ['Worked out here from HRDPS wind and the shape of the lake', 'Height is the average of the highest third of the waves.']),
};
export { compass, f1 };
